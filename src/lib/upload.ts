import { REPORTS_BUCKET, supabase } from './supabase'

/**
 * Upload a file to private storage with progress events (supabase-js has no progress callback).
 * Resolves when stored. An "already exists" response counts as success so a retry after a
 * network drop does not fail on a file that actually arrived.
 */
export async function uploadWithProgress(path: string, file: File, onProgress: (fraction: number) => void): Promise<void> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Your session has expired. Sign in again.')
  const base = import.meta.env.VITE_SUPABASE_URL as string
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string
  const url = `${base}/storage/v1/object/${REPORTS_BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', url)
    xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    xhr.setRequestHeader('apikey', key)
    xhr.setRequestHeader('x-upsert', 'false')
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream')
    xhr.setRequestHeader('cache-control', 'max-age=3600')
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total) }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve()
      const body = xhr.responseText || ''
      if (xhr.status === 409 || /already exists|Duplicate/i.test(body)) return resolve()
      let message = `Upload failed (${xhr.status})`
      try { message = JSON.parse(body).message || message } catch { /* keep default */ }
      reject(new Error(message))
    }
    xhr.onerror = () => reject(new Error('Network error while uploading'))
    xhr.ontimeout = () => reject(new Error('Upload timed out'))
    xhr.timeout = 15 * 60 * 1000
    xhr.send(file)
  })
}

/** Retry an async operation with exponential backoff. */
export async function withRetry<T>(fn: () => Promise<T>, attempts = 3, baseMs = 800): Promise<T> {
  let last: unknown
  for (let i = 0; i < attempts; i++) {
    try { return await fn() } catch (e) {
      last = e
      if (i < attempts - 1) await new Promise((r) => setTimeout(r, baseMs * 2 ** i))
    }
  }
  throw last
}

/** Run tasks with limited concurrency. */
export async function runPool<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      await worker(items[i])
    }
  })
  await Promise.all(runners)
}

export async function openOriginal(storagePath: string, filename: string, download = false) {
  const { data, error } = await supabase.storage.from(REPORTS_BUCKET).createSignedUrl(storagePath, 300, download ? { download: filename } : undefined)
  if (error || !data) throw error ?? new Error('Could not open file')
  window.open(data.signedUrl, '_blank', 'noopener')
}
