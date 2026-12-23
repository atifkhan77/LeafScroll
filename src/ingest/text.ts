// Text utilities shared by the browser worker and the Node training script.
// Nothing here may touch the DOM: DOMParser does not exist inside a Web Worker.

const ABBR = new Set(
  'mr mrs ms dr prof sr jr st vs etc eg ie cf al fig figs eq no nos vol vols ch chap pp ed eds trans approx dept inc ltd co corp gen col sgt capt lt rev hon viz ibid op cit sec art jan feb mar apr jun jul aug sept sep oct nov dec'.split(' '),
);

/** Split a paragraph into sentences. Handles abbreviations, initials, decimals and closing quotes. */
export function splitSentences(paragraph: string): string[] {
  const out: string[] = [];
  const re = /[.!?…]+["'”’)\]]*\s+/g;
  let start = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(paragraph))) {
    const end = m.index + m[0].length;
    const next = paragraph.slice(end, end + 2);
    if (!/^["'“‘(\[]?[A-Z0-9]/.test(next)) continue;
    if (m[0][0] === '.' && m[0][1] !== '.') {
      const word = /([A-Za-z.]+)$/.exec(paragraph.slice(Math.max(0, m.index - 14), m.index))?.[1] ?? '';
      const bare = word.replace(/\./g, '').toLowerCase();
      if (ABBR.has(bare)) continue;
      if (/^([A-Z]|[A-Za-z](\.[A-Za-z])+)$/.test(word) && word !== 'I') continue;
    }
    const s = paragraph.slice(start, end).trim();
    if (s) out.push(s);
    start = end;
  }
  const tail = paragraph.slice(start).trim();
  if (tail) out.push(tail);
  return out;
}

/** Collapse whitespace, drop soft hyphens, footnote markers and Gutenberg-style _emphasis_. */
export function cleanText(s: string): string {
  return s
    .replace(/\u00ad/g, '')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/\[(?:\d{1,4}|\*|[a-z]|Footnote[^\]]*|Illustration[^\]]*)\]/gi, '')
    .replace(/(^|[\s"“(])_([^_]+)_/g, '$1$2')
    .replace(/\s+/g, ' ')
    .replace(/ ([,.;:!?])/g, '$1')
    .trim();
}

export const STOP = new Set(
  `a about above after again against all almost also although always am among an and any are as at be became because become becomes been before being below between both but by can cannot could did do does doing done down during each either else even ever every few for from further get gets give given go goes got had has have having he hence her here hers herself him himself his how however i if in indeed into is it its itself just know last least less let like made make makes many may me might mine more most much must my myself near need neither never next no nor not nothing now of off often on once one ones only onto or other others our ours ourselves out over own part perhaps put quite rather said same say says see seem seems several shall she should since so some something still such take takes than that the their theirs them themselves then there therefore these they thing things this those though through thus to together too toward towards two under until unto up upon us use used very was way we well were what whatever when whence where whether which while who whole whom whose why will with within without would yet you your yours yourself yourselves
  whilst anything upon being priori ought etc
  three four five six first second third new good great little long man men mr mrs chapter book page different certain itself another don doesn isn didn won can't don't doesn't isn't it's`.split(/\s+/),
);

export function words(s: string): string[] {
  return s.toLowerCase().match(/[a-z][a-z'’-]*[a-z]|[a-z]/g) ?? [];
}

/** Very light stemmer: enough to match plurals and -ing/-ed variants when comparing ideas. */
export function stem(w: string): string {
  w = w.replace(/['’]s$/, '');
  if (w.length > 5 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 5 && /(sses|ches|shes|xes)$/.test(w)) return w.slice(0, -2);
  if (w.length > 6 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 5 && w.endsWith('ed')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}

export function contentStems(s: string): string[] {
  const out: string[] = [];
  for (const w of words(s)) if (w.length > 2 && !STOP.has(w)) out.push(stem(w));
  return out;
}
