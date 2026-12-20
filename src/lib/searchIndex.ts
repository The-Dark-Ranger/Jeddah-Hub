/* The site search's entries and how they are matched and ranked. */

export interface SearchEntry {
  kind: 'page' | 'initiative' | 'activity' | 'post';
  title: string;
  titleAr?: string;
  text?: string;
  textAr?: string;
  href: string;
}

/** Lowercase, without accents or Arabic vowel marks, and with the usual
 *  spellings of one Arabic letter treated alike (أ/إ/آ/ا, ى/ي, ة/ه). */
const plain = (s: string) => s.toLocaleLowerCase().normalize('NFKD')
  .replace(/[\u0300-\u036f\u064b-\u0655\u0670\u0640]/g, '')
  .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');

/** Entries holding every word typed, best first: titles that start with it,
 *  then titles that contain it, then the text. */
export function searchEntries(entries: SearchEntry[], typed: string, max = 12): SearchEntry[] {
  const query = plain(typed.trim());
  if (!query) return [];
  const words = query.split(/\s+/);
  return entries
    .map(entry => {
      const titles = [entry.title, entry.titleAr ?? ''].map(plain);
      const all = [...titles, plain(entry.text ?? ''), plain(entry.textAr ?? '')].join(' ');
      if (!words.every(w => all.includes(w))) return null;
      const score = titles.some(t => t.startsWith(query)) ? 3 : titles.some(t => t.includes(query)) ? 2 : titles.some(t => words.some(w => t.includes(w))) ? 1 : 0;
      return { entry, score };
    })
    .filter(r => r !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map(r => r.entry);
}
