/**
 * Integration tests against a running Supabase (local: `npx supabase start`).
 * Run with: SUPABASE_TEST_URL=http://127.0.0.1:54321 SUPABASE_TEST_ANON_KEY=... SUPABASE_TEST_SERVICE_KEY=... npm run test:db
 * They reset nothing themselves: run `npx supabase db reset` first so the first sign-up becomes the administrator.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it } from 'vitest'
import { createHash, randomUUID } from 'node:crypto'

const URL = process.env.SUPABASE_TEST_URL
const ANON = process.env.SUPABASE_TEST_ANON_KEY
const SERVICE = process.env.SUPABASE_TEST_SERVICE_KEY
const run = URL && ANON && SERVICE ? describe : describe.skip

const tag = randomUUID().slice(0, 8)
const client = () => createClient(URL!, ANON!, { auth: { persistSession: false, autoRefreshToken: false } })
const sha = (s: string) => createHash('sha256').update(s).digest('hex')

async function signUp(email: string, name: string): Promise<{ c: SupabaseClient; id: string }> {
  const c = client()
  const { data, error } = await c.auth.signUp({ email, password: 'Test-password-123', options: { data: { full_name: name } } })
  if (error) throw error
  return { c, id: data.user!.id }
}

run('database security and workflow', () => {
  let admin: { c: SupabaseClient; id: string }
  let incharge: { c: SupabaseClient; id: string }
  let viewer: { c: SupabaseClient; id: string }
  let other: { c: SupabaseClient; id: string }
  const dept: Record<string, string> = {}
  const svc = () => createClient(URL!, SERVICE!, { auth: { persistSession: false } })

  beforeAll(async () => {
    // The first account ever created becomes System Administrator.
    const { count } = await svc().from('profiles').select('*', { count: 'exact', head: true })
    if (count) throw new Error('Run `npx supabase db reset` before the integration tests (profiles table must be empty).')
    admin = await signUp(`admin-${tag}@bmh.test`, 'Test Admin')
    incharge = await signUp(`icu-${tag}@bmh.test`, 'ICU In-charge')
    viewer = await signUp(`viewer-${tag}@bmh.test`, 'Viewer')
    other = await signUp(`emd-${tag}@bmh.test`, 'EMD Head')
    const { data } = await admin.c.from('departments').select('id, code')
    for (const d of data ?? []) dept[d.code] = d.id
  })

  it('makes the first user an active System Administrator and others pending', async () => {
    const { data: a } = await admin.c.from('profiles').select('role, active').eq('id', admin.id).single()
    expect(a).toEqual({ role: 'system_admin', active: true })
    const { data: p } = await incharge.c.from('profiles').select('role, active').eq('id', incharge.id).single()
    expect(p).toEqual({ role: 'report_viewer', active: false })
  })

  it('pending accounts see no hospital data and admins are notified', async () => {
    const { data } = await incharge.c.from('departments').select('id')
    expect(data).toEqual([])
    const { data: notes } = await admin.c.from('notifications').select('title')
    expect(notes!.filter((n) => n.title === 'New account awaiting approval').length).toBe(3)
  })

  it('a pending user cannot promote themselves', async () => {
    await incharge.c.from('profiles').update({ role: 'system_admin', active: true }).eq('id', incharge.id)
    const { data } = await svc().from('profiles').select('role, active').eq('id', incharge.id).single()
    expect(data).toEqual({ role: 'report_viewer', active: false })
  })

  it('the administrator approves and assigns roles', async () => {
    for (const [u, role, d] of [[incharge, 'ward_incharge', 'ICU'], [viewer, 'report_viewer', null], [other, 'department_head', 'EMD']] as const) {
      const { error } = await admin.c.from('profiles').update({ role, active: true, department_id: d ? dept[d] : null }).eq('id', u.id)
      expect(error).toBeNull()
    }
    const { data } = await incharge.c.from('profiles').select('approved_at, approved_by').eq('id', incharge.id).single()
    expect(data!.approved_by).toBe(admin.id)
  })

  it('cannot remove the last active administrator', async () => {
    const { error } = await admin.c.from('profiles').update({ role: 'report_viewer' }).eq('id', admin.id)
    expect(error?.message).toMatch(/At least one active System Administrator/)
  })

  let icuDoc: string
  it('a ward in-charge uploads a report for their own department', async () => {
    const body = `ICU report ${tag}`
    const path = `${incharge.id}/batch-${tag}/icu.txt`
    const up = await incharge.c.storage.from('reports').upload(path, new Blob([body], { type: 'text/plain' }))
    expect(up.error).toBeNull()
    const { data: batch } = await incharge.c.from('upload_batches').insert({ uploaded_by: incharge.id, total_files: 1 }).select('id').single()
    const { data, error } = await incharge.c.from('documents').insert({
      batch_id: batch!.id, storage_path: path, original_filename: 'icu.txt', file_kind: 'text', file_size: body.length,
      sha256: sha(body), department_id: dept.ICU, report_date: '2026-11-30', uploaded_by: incharge.id,
    }).select('id, processing_status').single()
    expect(error).toBeNull()
    expect(data!.processing_status).toBe('uploaded')
    icuDoc = data!.id
  })

  it('a ward in-charge cannot file a report under another department', async () => {
    const { error } = await incharge.c.from('documents').insert({
      original_filename: 'emd.txt', file_kind: 'text', sha256: sha(`emd ${tag}`), department_id: dept.EMD, uploaded_by: incharge.id,
    })
    expect(error).not.toBeNull()
  })

  it('cannot upload into another user\'s storage folder', async () => {
    const up = await incharge.c.storage.from('reports').upload(`${other.id}/x/evil.txt`, new Blob(['x']))
    expect(up.error).not.toBeNull()
  })

  it('report viewers cannot upload', async () => {
    const up = await viewer.c.storage.from('reports').upload(`${viewer.id}/x/a.txt`, new Blob(['x']))
    expect(up.error).not.toBeNull()
    const { error } = await viewer.c.from('documents').insert({ original_filename: 'a', sha256: sha('a'), uploaded_by: viewer.id })
    expect(error).not.toBeNull()
  })

  it('detects duplicate files and never counts them twice', async () => {
    const { data: dupes } = await admin.c.rpc('find_duplicates', { p_hashes: [sha(`ICU report ${tag}`)] })
    expect(dupes![0].document_id).toBe(icuDoc)
    const { data } = await admin.c.from('documents').insert({
      original_filename: 'icu copy.txt', file_kind: 'text', sha256: sha(`ICU report ${tag}`), department_id: dept.ICU, uploaded_by: admin.id,
    }).select('processing_status, duplicate_of').single()
    expect(data).toEqual({ processing_status: 'duplicate', duplicate_of: icuDoc })
    const { data: summary } = await admin.c.rpc('dashboard_summary', { p_from: null, p_to: null, p_department: dept.ICU })
    expect(summary.total_reports).toBe(1)
    expect(summary.duplicates).toBe(1)
  })

  it('department-scoped users only see their own department', async () => {
    const { data: emdView } = await other.c.from('documents').select('id').eq('id', icuDoc)
    expect(emdView).toEqual([])
    const { data: viewerView } = await viewer.c.from('documents').select('id').eq('id', icuDoc)
    expect(viewerView).toHaveLength(1)
  })

  it('original files are readable only by people allowed to see the document', async () => {
    const { data: doc } = await admin.c.from('documents').select('storage_path').eq('id', icuDoc).single()
    const ok = await viewer.c.storage.from('reports').createSignedUrl(doc!.storage_path, 60)
    expect(ok.error).toBeNull()
    const denied = await other.c.storage.from('reports').createSignedUrl(doc!.storage_path, 60)
    expect(denied.error).not.toBeNull()
    const anon = await client().storage.from('reports').createSignedUrl(doc!.storage_path, 60)
    expect(anon.error).not.toBeNull()
  })

  it('a challenge cannot be marked resolved without evidence, and its history is kept', async () => {
    const { data: ch, error } = await incharge.c.from('challenges').insert({
      title: 'Windows have no curtains', category: 'infrastructure', department_id: dept.ICU, status: 'reported',
    }).select('id').single()
    expect(error).toBeNull()
    const bad = await incharge.c.from('challenges').update({ status: 'resolved', resolved_date: '2026-12-01' }).eq('id', ch!.id)
    expect(bad.error?.message).toMatch(/resolved_requires_evidence/)
    for (const [d, ex] of [['2026-11-30', 'Madirisha hayana mapazia'], ['2026-12-01', 'Bado madirisha hayana mapazia']]) {
      await incharge.c.from('challenge_occurrences').insert({ challenge_id: ch!.id, document_id: icuDoc, report_date: d, excerpt: ex })
    }
    const good = await incharge.c.from('challenges').update({ status: 'resolved', resolved_date: '2026-12-02', resolution_evidence: 'Ward report 02/12 confirms curtains installed' }).eq('id', ch!.id)
    expect(good.error).toBeNull()
    const { data: c2 } = await incharge.c.from('challenges').select('occurrence_count, first_reported_date, last_reported_date').eq('id', ch!.id).single()
    expect(c2).toEqual({ occurrence_count: 2, first_reported_date: '2026-11-30', last_reported_date: '2026-12-01' })
    const { data: hist } = await incharge.c.from('challenge_history').select('change_type').eq('challenge_id', ch!.id).order('id')
    expect(hist!.map((h) => h.change_type)).toEqual(['created', 'reported_again', 'reported_again', 'status_changed'])
    const { data: hidden } = await other.c.from('challenges').select('id').eq('id', ch!.id)
    expect(hidden).toEqual([])
  })

  it('patient identifiers are hidden unless explicitly authorised', async () => {
    const { data: pi } = await incharge.c.from('pressure_injuries').insert({
      document_id: icuDoc, department_id: dept.ICU, grade: 'Grade 2', anatomical_location: 'Buttock', case_status: 'existing',
    }).select('id').single()
    const denied = await incharge.c.from('pressure_injury_identifiers').insert({ pressure_injury_id: pi!.id, patient_name: 'Test Patient', registration_number: 'BM00000000' })
    expect(denied.error).not.toBeNull()
    await admin.c.from('profiles').update({ can_view_patient_identifiers: true }).eq('id', incharge.id)
    const ok = await incharge.c.from('pressure_injury_identifiers').insert({ pressure_injury_id: pi!.id, patient_name: 'Test Patient', registration_number: 'BM00000000' })
    expect(ok.error).toBeNull()
    const { data: viewerSees } = await viewer.c.from('pressure_injury_identifiers').select('*')
    expect(viewerSees).toEqual([])
    const { data: deid } = await viewer.c.from('pressure_injuries').select('grade').eq('id', pi!.id)
    expect(deid).toEqual([{ grade: 'Grade 2' }])
    // identifiers never enter the audit log
    const { data: audit } = await admin.c.from('audit_logs').select('new_data').eq('table_name', 'pressure_injury_identifiers')
    expect(JSON.stringify(audit)).not.toContain('Test Patient')
  })

  it('every change is audited and only management can read the audit trail', async () => {
    const { data } = await admin.c.from('audit_logs').select('action, table_name').eq('table_name', 'documents')
    expect(data!.length).toBeGreaterThan(0)
    const { data: denied } = await incharge.c.from('audit_logs').select('id')
    expect(denied).toEqual([])
    const del = await admin.c.from('audit_logs').delete().gt('id', 0).select('id')
    expect(del.data ?? []).toEqual([])
  })

  it('reports compliance per department', async () => {
    const { data } = await viewer.c.rpc('reporting_compliance', { p_from: '2026-11-30', p_to: '2026-12-01' })
    const icu = data!.find((r: { department_name: string }) => r.department_name === 'Intensive Care Unit')
    expect(icu).toMatchObject({ days_in_period: 2, days_reported: 1, compliance_pct: 50 })
  })

  it('only the background worker can claim documents from the queue', async () => {
    const { error } = await admin.c.rpc('claim_documents', { p_worker: 'x', p_limit: 1 })
    expect(error).not.toBeNull()
    const { data } = await svc().rpc('claim_documents', { p_worker: 'test-worker', p_limit: 5 })
    expect((data as { id: string }[]).map((d) => d.id)).toContain(icuDoc)
    const { data: after } = await admin.c.from('documents').select('processing_status, locked_by').eq('id', icuDoc).single()
    expect(after).toEqual({ processing_status: 'extracting', locked_by: 'test-worker' })
    await svc().from('documents').update({ processing_status: 'extracted', locked_at: null, locked_by: null }).eq('id', icuDoc)
  })

  it('ward reports found inside a compiled file are visible per department', async () => {
    const { data: batch } = await admin.c.from('upload_batches').insert({ uploaded_by: admin.id }).select('id').single()
    const { data: doc } = await admin.c.from('documents').insert({ batch_id: batch!.id, original_filename: 'compiled.docx', file_kind: 'docx', sha256: sha(`compiled ${tag}`), uploaded_by: admin.id }).select('id').single()
    await svc().from('document_sections').insert([
      { document_id: doc!.id, seq: 1, body: 'ICU report', department_id: dept.ICU },
      { document_id: doc!.id, seq: 2, body: 'EMD report', department_id: dept.EMD },
    ])
    const { data: icuSees } = await incharge.c.from('document_sections').select('body').eq('document_id', doc!.id)
    expect(icuSees).toEqual([{ body: 'ICU report' }])
    const { data: viewerSees } = await viewer.c.from('document_sections').select('body').eq('document_id', doc!.id)
    expect(viewerSees).toHaveLength(2)
    // a ward in-charge cannot move another department's report into theirs
    const { data: moved } = await incharge.c.from('document_sections').update({ department_id: dept.ICU }).eq('document_id', doc!.id).eq('seq', 2).select('id')
    expect(moved).toEqual([])
    // viewers cannot re-run extraction; editors can
    expect((await viewer.c.rpc('reprocess_document', { p_document_id: doc!.id })).error).not.toBeNull()
    expect((await admin.c.rpc('reprocess_document', { p_document_id: doc!.id })).error).toBeNull()
  })

  it('daily ward roll-call: worker marks, hand corrections, per-ward compliance', async () => {
    const { data: icuWard } = await svc().from('wards').select('id').eq('code', 'ICU').single()
    const { data: emdWard } = await svc().from('wards').select('id').eq('code', 'EMD').single()
    await svc().from('ward_submissions').upsert([
      { ward_id: icuWard!.id, department_id: dept.ICU, report_date: '2026-11-01', submitted: false, source: 'roll_call' },
      { ward_id: emdWard!.id, department_id: dept.EMD, report_date: '2026-11-01', submitted: true, source: 'roll_call' },
    ], { onConflict: 'ward_id,report_date' }).throwOnError()
    // users cannot pretend to be the roll-call, or mark another department's ward
    expect((await incharge.c.from('ward_submissions').upsert({ ward_id: icuWard!.id, report_date: '2026-11-02', submitted: true, source: 'roll_call', recorded_by: incharge.id }, { onConflict: 'ward_id,report_date' })).error).not.toBeNull()
    expect((await incharge.c.from('ward_submissions').upsert({ ward_id: emdWard!.id, report_date: '2026-11-01', submitted: false, source: 'user', recorded_by: incharge.id }, { onConflict: 'ward_id,report_date' })).error).not.toBeNull()
    // the ICU in-charge corrects their own ward's day
    expect((await incharge.c.from('ward_submissions').upsert({ ward_id: icuWard!.id, report_date: '2026-11-01', submitted: true, source: 'user', recorded_by: incharge.id }, { onConflict: 'ward_id,report_date' })).error).toBeNull()
    const { data: own } = await incharge.c.rpc('ward_compliance', { p_from: '2026-11-01', p_to: '2026-11-02' })
    expect((own as { ward_name: string }[]).map((r) => r.ward_name)).toEqual(['ICU'])
    expect((own as unknown[])[0]).toMatchObject({ days_in_period: 2, days_reported: 1, days_marked_missing: 0, days_unknown: 1, compliance_pct: 50 })
    const { data: all } = await viewer.c.rpc('ward_compliance', { p_from: '2026-11-01', p_to: '2026-11-01' })
    expect(all as unknown[]).toHaveLength(17)
  })

  it('anonymous visitors can read nothing', async () => {
    const anon = client()
    for (const t of ['departments', 'documents', 'profiles', 'challenges']) {
      const { data } = await anon.from(t).select('*')
      expect(data ?? []).toEqual([])
    }
  })
})
