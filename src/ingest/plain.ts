import type { Section } from '../types.ts';
import { cleanText } from './text.ts';
import { isNoiseTitle } from './epub.ts';

export function parseTxt(data: Uint8Array): { title: string; author: string; subjects: string; sections: Generator<Section & { frac: number }> } {
  let raw = new TextDecoder().decode(data).replace(/\r\n?/g, '\n');
  const title = /^Title:\s*(.+)$/m.exec(raw.slice(0, 5000))?.[1] ?? '';
  const author = /^Author:\s*(.+)$/m.exec(raw.slice(0, 5000))?.[1] ?? '';
  const a = raw.search(/^\*\*\* ?START OF/m);
  const b = raw.search(/^\*\*\* ?END OF/m);
  if (a >= 0) raw = raw.slice(raw.indexOf('\n', a), b > a ? b : undefined);
  function* sections(): Generator<Section & { frac: number }> {
    const paras = raw.split(/\n\s*\n/);
    let chapter = 0, count = 0, skip = false;
    let cur: Section = { title: '', chapter, blocks: [] };
    for (let i = 0; i < paras.length; i++) {
      const t = cleanText(paras[i].replace(/^#+\s*/, ''));
      if (!t) continue;
      const head = t.length < 80 && (/^#/.test(paras[i]) || /^(chapter|part|book|section)\b/i.test(t) || (t === t.toUpperCase() && /[A-Z]{3}/.test(t)));
      if (head || count > 5000) {
        if (count > 250) { yield { ...cur, frac: i / paras.length }; cur = { title: '', chapter: ++chapter, blocks: [] }; count = 0; }
        if (head) {
          skip = isNoiseTitle(t);
          if (!skip) count === 0 ? (cur.title = t) : cur.blocks.push({ h: true, t });
          continue;
        }
      }
      if (skip) continue;
      cur.blocks.push({ t });
      count += t.split(' ').length;
    }
    if (count > 40) yield { ...cur, frac: 1 };
  }
  return { title, author, subjects: '', sections: sections() };
}
