/* The site search's entries and how they are matched and ranked. */

export type SearchKind = 'page' | 'initiative' | 'activity' | 'post';

export interface SearchEntry {
  kind: SearchKind;
  title: string;
  titleAr?: string;
  text?: string;
  textAr?: string;
  href: string;
  /** A small picture (initiatives, activities, posts). */
  image?: string;
  /** A past activity. */
  past?: boolean;
}

/** Lowercase, without accents or Arabic vowel marks, and with the usual
 *  spellings of one Arabic letter treated alike (أ/إ/آ/ا, ى/ي, ة/ه). */
export const plain = (s: string) => s.toLocaleLowerCase().normalize('NFKD')
  .replace(/[\u0300-\u036f\u064b-\u0655\u0670\u0640]/g, '')
  .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');

/** Whether two words are at most one typo apart (a letter added, missing,
 *  changed or two swapped). Only for words of 4 letters or more. */
function oneTypo(a: string, b: string): boolean {
  if (a.length < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (i === a.length && i === b.length) return true;
  const rest = (x: number, y: number) => a.slice(i + x) === b.slice(i + y);
  if (a.length === b.length) return rest(1, 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && rest(2, 2));
  return a.length > b.length ? rest(1, 0) : rest(0, 1);
}

/** Entries holding every word typed, best first: titles that start with it,
 *  then titles with a word starting with it, then titles that contain it,
 *  then the text. Nothing found: words one typo away count too. */
export function searchEntries(entries: SearchEntry[], typed: string, max = 12): SearchEntry[] {
  const query = plain(typed.trim());
  if (!query) return [];
  const words = query.split(/\s+/);
  const prepared = entries.map(entry => {
    const titles = [entry.title, entry.titleAr ?? ''].map(plain);
    const all = [...titles, plain(entry.text ?? ''), plain(entry.textAr ?? '')].join(' ');
    return { entry, titles, all, tokens: all.split(/[^\p{L}\p{N}]+/u) };
  });
  const rank = (loose: boolean) => prepared
    .map(({ entry, titles, all, tokens }) => {
      const has = (w: string) => all.includes(w) || (loose && tokens.some(tk => oneTypo(w, tk) || oneTypo(w, tk.slice(0, w.length))));
      if (!words.every(has)) return null;
      const score = titles.some(t => t.startsWith(query)) ? 4
        : titles.some(t => t.includes(' ' + query)) ? 3
          : titles.some(t => t.includes(query)) ? 2
            : titles.some(t => words.some(w => t.includes(w))) ? 1 : 0;
      return { entry, score };
    })
    .filter(r => r !== null)
    .sort((a, b) => b.score - a.score);
  const found = rank(false);
  return (found.length ? found : rank(true)).slice(0, max).map(r => r.entry);
}

/** The parts of `text` to mark as matching what was typed. */
export function matchParts(text: string, typed: string): { text: string; hit: boolean }[] {
  const words = typed.trim().split(/\s+/).filter(w => w.length > 1).map(plain);
  if (!words.length || !text) return [{ text, hit: false }];
  // Compared letter by letter in plain form; both have the same length
  // unless a letter decomposes (é), and then nothing is marked.
  const flat = plain(text);
  if (flat.length !== text.length) return [{ text, hit: false }];
  const hit = new Array<boolean>(text.length).fill(false);
  for (const w of words) for (let i = flat.indexOf(w); i !== -1; i = flat.indexOf(w, i + w.length)) hit.fill(true, i, i + w.length);
  const parts: { text: string; hit: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = parts[parts.length - 1];
    if (last && last.hit === hit[i]) last.text += text[i]; else parts.push({ text: text[i], hit: hit[i] });
  }
  return parts;
}
