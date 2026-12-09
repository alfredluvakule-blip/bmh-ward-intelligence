const SW = ['ya', 'wa', 'na', 'kwa', 'za', 'la', 'wagonjwa', 'leo', 'changamoto', 'mafanikio', 'hatua', 'bado', 'kuna', 'hakuna', 'ni', 'katika', 'idara', 'wodi', 'tunaendelea', 'kufuatilia', 'vya', 'cha', 'hii', 'huo']
const EN = ['the', 'and', 'of', 'to', 'in', 'is', 'was', 'for', 'patients', 'ward', 'with', 'on', 'are', 'have', 'been', 'report', 'done', 'all', 'not']

/** Rough language label for mixed Kiswahili/English reports: 'sw', 'en' or 'sw+en'. */
export function detectLanguage(text: string): string | null {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? []
  if (words.length < 5) return null
  const sw = words.filter((w) => SW.includes(w)).length
  const en = words.filter((w) => EN.includes(w)).length
  if (sw + en === 0) return null
  const r = sw / (sw + en)
  return r > 0.8 ? 'sw' : r < 0.2 ? 'en' : 'sw+en'
}
