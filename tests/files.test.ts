import { describe, expect, it } from 'vitest'
import { detectFileKind, guessDateFromName, guessShiftFromName, isWhatsAppLine, safeStorageName } from '../src/lib/files'
import { can } from '../src/lib/permissions'

describe('detectFileKind', () => {
  it('recognises report formats', () => {
    expect(detectFileKind('30th december.docx')).toBe('docx')
    expect(detectFileKind('ICU.PDF')).toBe('pdf')
    expect(detectFileKind('census.xlsx')).toBe('xlsx')
    expect(detectFileKind('IMG-20261130-WA0004.jpg')).toBe('image')
  })
  it('recognises WhatsApp exports by name and by content', () => {
    expect(detectFileKind('WhatsApp Chat with BMH Wodi.zip')).toBe('whatsapp_zip')
    expect(detectFileKind('WhatsApp Chat with BMH Wodi.txt')).toBe('whatsapp_txt')
    expect(detectFileKind('_chat.txt')).toBe('whatsapp_txt')
    expect(detectFileKind('export.txt', '30/11/2026, 15:02 - Sister In-charge: TAARIFA YA USIMAMIZI WA WODI')).toBe('whatsapp_txt')
    expect(detectFileKind('notes.txt', 'Meeting notes')).toBe('text')
    expect(detectFileKind('archive.zip')).toBe('other')
  })
  it('matches Android and iOS line formats', () => {
    expect(isWhatsAppLine('[01/12/2026, 09:14:05] ICU: report')).toBe(true)
    expect(isWhatsAppLine('1/12/26, 9:14 PM - VIP 2: report')).toBe(true)
    expect(isWhatsAppLine('TAARIFA YA USIMAMIZI')).toBe(false)
  })
})

describe('guessDateFromName', () => {
  it('parses numeric dates', () => {
    expect(guessDateFromName('ICU 30.11.2026.pdf')).toBe('2026-11-30')
    expect(guessDateFromName('2026-12-01 EMD.docx')).toBe('2026-12-01')
    expect(guessDateFromName('report 01-12-26.docx')).toBe('2026-12-01')
  })
  it('parses English and Kiswahili month names when a year is present', () => {
    expect(guessDateFromName('30th December 2026.docx')).toBe('2026-12-30')
    expect(guessDateFromName('1 Desemba 2026 VIP.docx')).toBe('2026-12-01')
  })
  it('never invents a missing year or an impossible date', () => {
    expect(guessDateFromName('30th december.docx')).toBeNull()
    expect(guessDateFromName('31.02.2026.pdf')).toBeNull()
  })
})

describe('guessShiftFromName', () => {
  it('handles English and Kiswahili', () => {
    expect(guessShiftFromName('Private ward shift ya usiku.docx')).toBe('night')
    expect(guessShiftFromName('VIP asubuhi.docx')).toBe('morning')
    expect(guessShiftFromName('Night report.pdf')).toBe('night')
    expect(guessShiftFromName('report.pdf')).toBeNull()
  })
})

describe('safeStorageName', () => {
  it('removes unsafe characters', () => {
    expect(safeStorageName('Taarifa ya wodi (VIP) #2.docx')).toBe('Taarifa_ya_wodi_VIP_2.docx')
    expect(safeStorageName('../../etc/passwd')).not.toContain('/')
  })
})

describe('permissions', () => {
  const p = (role: Parameters<typeof can>[0] extends infer T ? T extends { role: infer R } ? R : never : never, extra = {}) =>
    ({ role, active: true, can_view_patient_identifiers: false, ...extra })
  it('only uploader roles can upload', () => {
    expect(can(p('ward_incharge'), 'upload')).toBe(true)
    expect(can(p('report_viewer'), 'upload')).toBe(false)
  })
  it('inactive accounts can do nothing', () => {
    expect(can({ role: 'system_admin', active: false, can_view_patient_identifiers: true }, 'manage_users')).toBe(false)
  })
  it('patient identifiers need explicit authorisation', () => {
    expect(can(p('system_admin'), 'view_patient_identifiers')).toBe(false)
    expect(can(p('nursing_officer', { can_view_patient_identifiers: true }), 'view_patient_identifiers')).toBe(true)
  })
})
