import { describe, expect, it } from 'vitest'
import { looksLikeWhatsApp, parseWhatsAppChat } from '../worker/whatsapp'
import { detectSections, detectShift, matchUnit, parseDate, type OrgUnit } from '../worker/sections'
import { textToBlocks } from '../worker/types'
import { parseTesseractTsv } from '../worker/extract/ocr'
import { extractCsv } from '../worker/extract/spreadsheet'
import { detectLanguage } from '../worker/language'

const units: OrgUnit[] = [
  { id: 'd-paed', departmentId: 'd-paed', name: 'Paediatric Ward', aliases: ['Wodi ya Watoto', 'Paeds'], kind: 'department' },
  { id: 'w-paed', departmentId: 'd-paed', name: 'Paediatric Ward', aliases: ['Wodi ya Watoto'], kind: 'ward' },
  { id: 'd-vip', departmentId: 'd-vip', name: 'VIP Wards', aliases: ['VIP'], kind: 'department' },
  { id: 'w-vip1', departmentId: 'd-vip', name: 'VIP 1', aliases: ['VIP 01'], kind: 'ward' },
  { id: 'w-vip2', departmentId: 'd-vip', name: 'VIP 2', aliases: ['VIP 02'], kind: 'ward' },
  { id: 'd-icu', departmentId: 'd-icu', name: 'Intensive Care Unit', aliases: ['ICU'], kind: 'department' },
  { id: 'd-nurs', departmentId: 'd-nurs', name: 'Nursing Services Directorate', aliases: ['Nursing Services'], kind: 'department', reports: false },
  { id: 'd-eng', departmentId: 'd-eng', name: 'Engineering and Maintenance', aliases: ['Engineering', 'Ufundi'], kind: 'department', reports: false },
  { id: 'd-pmu', departmentId: 'd-pmu', name: 'Procurement (PMU)', aliases: ['Manunuzi'], kind: 'department', reports: false },
]

describe('WhatsApp chat parser', () => {
  it('parses Android exports with multi-line messages and attachments', () => {
    const chat = [
      '30/11/2026, 14:58 - Messages and calls are end-to-end encrypted.',
      '30/11/2026, 15:02 - Sr. Wodi ya Watoto: TAARIFA YA USIMAMIZI WA WODI',
      'WODI YA WATOTO',
      'CHANGAMOTO: Madirisha hayana mapazia',
      '30/11/2026, 15:05 - Sr. Wodi ya Watoto: IMG-20261130-WA0004.jpg (file attached)',
      'Taarifa ya leo',
      '01/12/2026, 09:10 - ICU Incharge: <Media omitted>',
    ].join('\n')
    const m = parseWhatsAppChat(chat)
    expect(m).toHaveLength(4)
    expect(m[0].isSystem).toBe(true)
    expect(m[1]).toMatchObject({ sender: 'Sr. Wodi ya Watoto', sentAt: '2026-11-30T15:02:00+03:00', lineNumber: 2 })
    expect(m[1].body).toContain('Madirisha hayana mapazia')
    expect(m[2]).toMatchObject({ attachment: 'IMG-20261130-WA0004.jpg', body: 'Taarifa ya leo' })
    expect(m[3].mediaOmitted).toBe(true)
  })
  it('parses iPhone exports and 12-hour clocks, detecting month-first dates', () => {
    const chat = '[11/30/26, 3:02:11 PM] VIP 2: Report attached\n[11/30/26, 3:03:00 PM] VIP 2: <attached: 00000012-DOCUMENT-ward report.pdf>'
    const m = parseWhatsAppChat(chat)
    expect(m[0].sentAt).toBe('2026-11-30T15:02:11+03:00')
    expect(m[1].attachment).toBe('00000012-DOCUMENT-ward report.pdf')
  })
  it('recognises chat exports', () => {
    expect(looksLikeWhatsApp('30/11/2026, 15:02 - A: x\n30/11/2026, 15:03 - B: y')).toBe(true)
    expect(looksLikeWhatsApp('TAARIFA YA USIMAMIZI WA WODI\nVIP 2')).toBe(false)
  })
})

describe('ward and date detection', () => {
  it('prefers wards, reporting units and longer aliases', () => {
    expect(matchUnit('TAARIFA YA USIMAMIZI WA WODI · WODI YA WATOTO', units)?.id).toBe('w-paed')
    expect(matchUnit('DIRECTORATE OF NURSING SERVICES · VIP 01 DAILY WARD REPORT', units)?.id).toBe('w-vip1')
    expect(matchUnit('the icu team', units, 'the icu team')).toBeNull() // short aliases must be capitalised
  })
  it('reads BMH date and shift formats', () => {
    expect(parseDate('Tarehe: 30/11/2026  |  Saa: 9:00 mchana')).toBe('2026-11-30')
    expect(parseDate('MCHANA 01/12–2026')).toBe('2026-12-01')
    expect(parseDate('31/02/2026')).toBeNull()
    expect(detectShift('SHIFT YA USIKU')).toBe('night')
    expect(detectShift('SHIFT YA ASUBUHI NA MCHANA')).toBe('day')
    expect(detectShift('SAA: 1:00 JIONI')).toBe('evening')
  })
})

describe('splitting compiled reports', () => {
  const text = [
    'THE BENJAMIN MKAPA HOSPITAL', 'TAARIFA YA USIMAMIZI WA WODI', 'VIP 2 Tarehe: 30/11/2026 | Saa: 9:00 mchana',
    '5. MAFANIKIO YA LEO', 'Mapazia yamefungwa',
    '6. CHANGAMOTO ZILIZOJITOKEZA', 'Upungufu wa drip stand taarifa imeshatolewa kwa idara ya manunuzi',
    '7. HATUA ZA UFUATILIAJI', 'Kuendelea kufuatilia',
    'TAARIFA YA USIMAMIZI WA WODI', 'WODI YA WATOTO',
    '6.MAFANIKIO YA LEO', 'Ward round zote zimepitwa',
    '7.CHANGAMOTO ZILIZOPO', 'Bado madirisha hayana mapazia, ofisi ya Engineer wanalifahamu',
    '01/12/2026', 'INTENSIVE CARE UNIT (ICU)', 'CHANGAMOTO', 'Hakuna changamoto mpya',
    'Some text with no heading at all and no ward mentioned in it',
  ].join('\n')
  const secs = detectSections(textToBlocks(text), { units })

  it('finds one section per ward report and ignores offices mentioned in sentences', () => {
    expect(secs.map((s) => s.wardId ?? s.departmentId)).toEqual(['w-vip2', 'w-paed', 'd-icu'])
  })
  it('records where each date came from', () => {
    expect(secs.map((s) => [s.reportDate, s.dateSource])).toEqual([
      ['2026-11-30', 'explicit'], ['2026-11-30', 'inherited'], ['2026-12-01', 'explicit'],
    ])
    expect(secs[1].reviewReason).toContain('earlier section')
  })
  it('lists missing parts of a report', () => {
    expect(secs[0].missingItems).toEqual([])
    expect(secs[2].missingItems).toContain('achievements')
  })
  it('flags sections without a ward', () => {
    const s = detectSections(textToBlocks('Some report with no heading\nCHANGAMOTO: maji'), { units })
    expect(s[0]).toMatchObject({ needsReview: true, wardSource: 'none', dateSource: 'none' })
  })
  it('flags a date far from the others as a probable typing error', () => {
    const t = ['VIP 2 Tarehe: 01/12/2026', 'x', 'WODI YA WATOTO Tarehe: 01/12/2026', 'y', 'ICU', 'Tarehe: 02/11/2026', 'z', 'VIP 01', 'Tarehe: 02/12/2026', 'w'].join('\n')
    const s = detectSections(textToBlocks(t), { units })
    const odd = s.find((x) => x.reportDate === '2026-11-02')!
    expect(odd.needsReview).toBe(true)
    expect(odd.reviewReason).toMatch(/typing error/)
  })
})

describe('other extractors', () => {
  it('parses Tesseract TSV with confidence', () => {
    const tsv = 'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n' +
      '5\t1\t1\t1\t1\t1\t0\t0\t1\t1\t90\tTAARIFA\n5\t1\t1\t1\t1\t2\t0\t0\t1\t1\t80\tYA\n5\t1\t1\t1\t2\t1\t0\t0\t1\t1\t70\tWODI\n'
    expect(parseTesseractTsv(tsv)).toEqual({ text: 'TAARIFA YA\nWODI', confidence: 80 })
  })
  it('parses CSV with quotes and semicolons', () => {
    expect(extractCsv('Ward;Beds\n"VIP; 2";10\n')).toEqual([{ kind: 'table', rows: [['Ward', 'Beds'], ['VIP; 2', '10']] }])
  })
  it('labels Kiswahili, English and mixed text', () => {
    expect(detectLanguage('Wagonjwa wote wa wodi ya watoto wamepata huduma leo na changamoto ni za maji')).toBe('sw')
    expect(detectLanguage('All patients in the ward were reviewed and the report is done for the day')).toBe('en')
  })
})

import { inferMetadata } from '../worker/process'
import type { DetectedSection } from '../worker/sections'

describe('document metadata inference', () => {
  const sec = (p: Partial<DetectedSection>): DetectedSection => ({
    seq: 1, heading: null, blocks: [], body: '', departmentId: null, wardId: null, wardSource: 'none', reportDate: null,
    dateSource: 'none', reportTime: null, shift: 'unknown', confidence: 0.5, missingItems: [], needsReview: false, reviewReason: null, ...p,
  })
  const base = { metadata_source: 'unknown', department_id: null, ward_id: null, report_date: null, shift: 'unknown' }
  it('fills department, ward, date and shift from the report when nobody entered them', () => {
    const r = inferMetadata(base, [sec({ departmentId: 'd-vip', wardId: 'w-vip2', wardSource: 'heading', reportDate: '2026-12-02', dateSource: 'explicit', shift: 'day' })])
    expect(r.patch).toEqual({ department_id: 'd-vip', ward_id: 'w-vip2', report_date: '2026-12-02', shift: 'day', metadata_source: 'ai_detected' })
  })
  it('never overrides what a person entered, but reports the contradiction', () => {
    const r = inferMetadata({ ...base, metadata_source: 'user_entered', department_id: 'd-paed' }, [sec({ departmentId: 'd-vip', wardSource: 'heading' })])
    expect(r.patch).toEqual({})
    expect(r.warnings[0]).toMatch(/differs/)
  })
  it('lets the report heading correct a guess from a WhatsApp caption, and flags it', () => {
    const r = inferMetadata({ ...base, metadata_source: 'ai_detected', department_id: 'd-paed', ward_id: 'w-paed' }, [sec({ departmentId: 'd-vip', wardId: 'w-vip2', wardSource: 'heading' })])
    expect(r.patch).toMatchObject({ department_id: 'd-vip', ward_id: 'w-vip2' })
    expect(r.warnings).toHaveLength(1)
  })
  it('ignores dates flagged as typing errors', () => {
    const r = inferMetadata(base, [
      sec({ reportDate: '2026-11-02', dateSource: 'explicit', reviewReason: 'possible typing error' }),
      sec({ reportDate: '2026-12-01', dateSource: 'explicit' }),
    ])
    expect(r.patch.report_date).toBe('2026-12-01')
  })
})

describe('Ward / in-charge list', () => {
  // mirrors the roster wards in supabase/seed.sql
  const roster: OrgUnit[] = [
    ['ORTHO', ['OT&Neuro', 'OT & Neuro', 'Orthopaedic & Neuro', 'Neuro']], ['GS', ['GS', 'General Surgery', 'Surgical Ward']],
    ['URO', ['Urology', 'Urology ward']], ['BMT', ['BMT', 'BMT ward']], ['MMW', ['MMW', 'Male Medical Ward', 'Internal I', 'Internal II', 'IF']],
    ['FMW', ['FMW', 'Female Medical Ward']], ['PAED', ['Paediatric', 'Pediatric', 'Pediatrick', 'Paediatric ward']],
    ['LABOUR', ['Labour ward', 'Labour']], ['NCU', ['NICU', 'NCU']], ['GYN', ['GYN', 'Gynae', 'Gynaecology']],
    ['VIP2', ['VIP 2', 'VIP2', 'VIP II']], ['VIP1', ['VIP 1', 'VIP1', 'VIP I']], ['PRIV', ['Private', 'Private Ward']],
    ['CCU', ['CCU']], ['ICU', ['ICU']], ['THR', ['Theatre', 'OT']], ['EMD', ['EMD']],
  ].map(([code, aliases]) => ({ id: code as string, departmentId: 'd', name: code as string, aliases: aliases as string[], kind: 'ward' as const }))
  const list = `this are ward
1.	Paul Byarugaba-OT&Neuro❎
2.	Alex  Gogadi Patrick– GS❎
3.	Rhoda Mdoe- Urology ward❎
4.	Aleni  Patrick –BMT ward❎
5.	Amri Msoke-Male medical ward✅
6.	Japhet Lobo-Female Medical ward❎
7.	Idd Idd-Pediatrick ward✅
8.	Alex Linje– Labour ward❎
9.	Neema Gwehela- NICU❎
10.	Joyce Anderson – GYN❎
11.	.Erasmi Yust – VIP II✅
12.	Musa Malolo] – VIP I✅
13.	Christina Benny – Private ward❎
14.	Daniel Manusa –CCU❎
15.	Omary Seleman-ICU❎
16.        Mary Silas-Theatre❎
17.	Pascal Methusela-EMD❎`
  it('reads every ward and in-charge, ignoring the emoji marks', async () => {
    const { parseRoster } = await import('../worker/roster')
    const r = parseRoster(list, roster)!
    expect(r).toHaveLength(17)
    expect(r.map((e) => e.unit?.id)).toEqual(['ORTHO', 'GS', 'URO', 'BMT', 'MMW', 'FMW', 'PAED', 'LABOUR', 'NCU', 'GYN', 'VIP2', 'VIP1', 'PRIV', 'CCU', 'ICU', 'THR', 'EMD'])
    expect(r[4].inCharge).toBe('Amri Msoke')
    expect(r[0]).toMatchObject({ position: 1, inCharge: 'Paul Byarugaba' })
    expect(r[10].inCharge).toBe('Erasmi Yust')
    expect(r[11].inCharge).toBe('Musa Malolo')
  })
  it('ignores ordinary messages', async () => {
    const { parseRoster } = await import('../worker/roster')
    expect(parseRoster('Asante sana ✅\nTaarifa imepokelewa', roster)).toBeNull()
    expect(parseRoster('1. Dawa zimefika - ICU\nAsante', roster)).toBeNull()
  })
})
