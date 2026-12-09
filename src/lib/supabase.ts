import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isConfigured = Boolean(url && key)

export const supabase = createClient(url ?? 'http://localhost', key ?? 'missing-key', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
})

export const REPORTS_BUCKET = 'reports'

/** Record an application event (login, download, export) in the audit trail. Never throws. */
export async function logEvent(action: string, table?: string, recordId?: string, details?: Record<string, unknown>) {
  try {
    await supabase.rpc('log_event', {
      p_action: action,
      p_table: table ?? null,
      p_record: recordId ?? null,
      p_details: details ?? null,
    })
  } catch {
    /* audit logging must never break the UI */
  }
}
