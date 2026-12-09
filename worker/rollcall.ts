import { matchUnit, type OrgUnit } from './sections'

/** One line of a daily-report roll-call, e.g. "5. Amri Msoke-Male medical ward✅" */
export interface RollCallEntry {
  position: number | null
  inCharge: string | null
  unitText: string
  submitted: boolean
  line: string
  unit: OrgUnit | null
}

const YES = /(✅|✔️?|☑️?|🟢|\[x\])/u
const NO = /(❎|❌|✖️?|🔴|⛔)/u
const MARK = /(✅|✔️?|☑️?|🟢|❎|❌|✖️?|🔴|⛔|\[x\])/gu

/**
 * Parses a roll-call list of reporting wards marked ✅ (report submitted) or ❎/❌ (not submitted).
 * Returns null unless at least three lines look like roll-call entries, so ordinary messages that
 * happen to contain an emoji are not mistaken for one.
 */
export function parseRollCall(text: string, units: OrgUnit[]): RollCallEntry[] | null {
  const entries: RollCallEntry[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const yes = YES.test(line), no = NO.test(line)
    if (yes === no) continue // no mark, or contradictory marks
    let rest = line.replace(MARK, '').trim()
    const pos = rest.match(/^(\d{1,2})\s*[.)\]]?\s*[.)\]]?\s*/)
    const position = pos ? +pos[1] : null
    if (pos) rest = rest.slice(pos[0].length)
    rest = rest.replace(/^[.\-–—\s]+/, '').replace(/[\]\[]/g, ' ').trim()
    // "Name – Ward" or "Name-Ward"; the ward is the part after the last dash
    const m = rest.match(/^(.*?)\s*[-–—:]\s*([^-–—:]+)$/)
    const inCharge = m ? m[1].replace(/\s+/g, ' ').trim() || null : null
    const unitText = (m ? m[2] : rest).replace(/\s+/g, ' ').trim()
    if (!unitText) continue
    const unit = matchUnit(unitText, units, unitText)
    entries.push({ position, inCharge, unitText, submitted: yes, line, unit })
  }
  return entries.length >= 3 ? entries : null
}
