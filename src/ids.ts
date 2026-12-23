/** cyrb128: fast synchronous 128-bit content hash, formatted as a UUID so ids are stable across devices. */
export function contentId(s: string): string {
  let a = 1779033703, b = 3144134277, c = 1013904242, d = 2773480762;
  for (let i = 0; i < s.length; i++) {
    const k = s.charCodeAt(i);
    a = b ^ Math.imul(a ^ k, 597399067);
    b = c ^ Math.imul(b ^ k, 2869860233);
    c = d ^ Math.imul(c ^ k, 951274213);
    d = a ^ Math.imul(d ^ k, 2716044179);
  }
  a = Math.imul(c ^ (a >>> 18), 597399067);
  b = Math.imul(d ^ (b >>> 22), 2869860233);
  c = Math.imul(a ^ (c >>> 17), 951274213);
  d = Math.imul(b ^ (d >>> 19), 2716044179);
  const h = [a, b, c, d].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20)}`;
}

export const normalize = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const bookKey = (title: string, author: string) => normalize(title) + '::' + normalize(author);
export const bookId = (title: string, author: string) => contentId('book:' + bookKey(title, author));
export const cardId = (book: string, title: string, core: string) => contentId(`card:${book}:${normalize(title)}:${normalize(core)}`);

/** Same id whichever leaf comes first. */
export const vineId = (a: string, b: string) => contentId('vine:' + [a, b].sort().join(':'));

/** The public dedupe fingerprint from the spec: sha256(normalize(title) || '::' || normalize(author)). */
export async function fingerprint(title: string, author: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(bookKey(title, author)));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
