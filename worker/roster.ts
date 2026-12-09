import { matchUnit, type OrgUnit } from './sections'

/** One line of the ward / in-charge list, e.g. "5. Amri Msoke-Male medical ward" */
export interface RosterEntry {
  position: number | null
  inCharge: string | null
  unitText: string
  line: string
  unit: OrgUnit | null
}

// Emoji and tick marks people add to the list carry no meaning and are ignored.
const MARKS = /[✅❎❌✔✖☑⛔️]|\u{1F7E2}|\u{1F534}|\[x\]/gu

/**
 * Parses a numbered "In-charge name - Ward" list (the hospital's ward / in-charge roster).
 * Returns null unless at least three numbered lines name a known ward, so ordinary messages
 * are not mistaken for one.
 */
export function parseRoster(text: string, units: OrgUnit[]): RosterEntry[] | null {
  const entries: RosterEntry[] = []
  for (const raw of text.split(/\r?\n/)) {
    let rest = raw.replace(MARKS, '').trim()
    const pos = rest.match(/^(\d{1,2})\s*[.)\]]\s*[.)\]]?\s*/)
    if (!pos) continue
    rest = rest.slice(pos[0].length).replace(/^[.\-–—\s]+/, '').replace(/[\]\[]/g, ' ').trim()
    const m = rest.match(/^(.*?)\s*[-–—:]\s*([^-–—:]+)$/)
    if (!m) continue
    const inCharge = m[1].replace(/\s+/g, ' ').trim() || null
    const unitText = m[2].replace(/\s+/g, ' ').trim()
    const unit = matchUnit(unitText, units, unitText)
    if (unit?.kind !== 'ward') continue
    entries.push({ position: +pos[1], inCharge, unitText, line: raw.trim(), unit })
  }
  return entries.length >= 3 ? entries : null
}
