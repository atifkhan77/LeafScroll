// PDF reader. Rebuilds paragraphs, headings and hyphenated words from positioned
// glyph runs, and drops running headers, footers and page numbers.
import type { Section } from '../types.ts';
import { cleanText } from './text.ts';
import { isNoiseTitle } from './epub.ts';

interface Line { t: string; x: number; y: number; size: number; right: number; page: number; top: boolean; bottom: boolean; bold: boolean }
const WINDOW = 24;

async function load() {
  // Running the parser inside our own worker: no second worker, no postMessage copies.
  const [lib, w] = await Promise.all([
    // @ts-expect-error minified build ships without types
    import('pdfjs-dist/legacy/build/pdf.min.mjs'),
    // @ts-expect-error the worker bundle ships without types
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs'),
  ]);
  (globalThis as any).pdfjsWorker = w;
  return lib as typeof import('pdfjs-dist');
}

export async function parsePdf(data: Uint8Array): Promise<{ title: string; author: string; subjects: string; sections: AsyncGenerator<Section & { frac: number }> }> {
  const lib = await load();
  let doc: Awaited<ReturnType<typeof lib.getDocument>['promise']>;
  try {
    doc = await lib.getDocument({ data, disableFontFace: true, useSystemFonts: false, verbosity: 0, isEvalSupported: false } as any).promise;
  } catch (e: any) {
    if (e?.name === 'PasswordException') throw new Error('This PDF is password-protected. Remove the password and try again.');
    throw new Error('This file is not a readable PDF. It may be damaged or incompletely downloaded.');
  }
  const info: any = await doc.getMetadata().then((m) => m.info, () => ({}));

  async function pageLines(n: number): Promise<Line[]> {
    const page = await doc.getPage(n);
    const h = page.view[3] - page.view[1];
    const { items } = await page.getTextContent();
    const lines: Line[] = [];
    let cur: Line | null = null;
    for (const it of items as any[]) {
      if (typeof it.str !== 'string') continue;
      const [, , c, d, x, y] = it.transform;
      const size = Math.hypot(c, d) || it.height || 10;
      if (Math.abs(it.transform[1]) > 0.01 * size) continue; // rotated margin text
      if (it.str.trim()) {
        const same = cur && Math.abs(cur.y - y) < Math.max(size, cur.size) * 0.55 && x >= cur.right - size * 1.5;
        if (!same) {
          cur = { t: '', x, y, size, right: x, page: n, top: y > h * 0.92, bottom: y < h * 0.08, bold: /bold|black|heavy|medi/i.test(it.fontName) };
          lines.push(cur);
        }
        if (cur!.t && !cur!.t.endsWith(' ') && x - cur!.right > size * 0.15) cur!.t += ' ';
        cur!.t += it.str;
        cur!.right = x + it.width;
        if (it.str.trim().length > 2) cur!.size = Math.max(cur!.size, size);
      } else if (cur && it.str) cur.t += ' ';
    }
    page.cleanup();
    return lines.map((l) => ({ ...l, t: l.t.replace(/\s+/g, ' ').trim() })).filter((l) => l.t);
  }

  const windowLines = async (from: number) => {
    const ns = Array.from({ length: Math.min(WINDOW, doc.numPages - from + 1) }, (_, i) => from + i);
    return Promise.all(ns.map(pageLines));
  };

  const first = await windowLines(1);
  const sizes = new Map<number, number>();
  for (const p of first) for (const l of p) {
    const k = Math.round(l.size * 2) / 2;
    sizes.set(k, (sizes.get(k) ?? 0) + l.t.length);
  }
  const body = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;
  const chars = first.reduce((a, p) => a + p.reduce((x, l) => x + l.t.length, 0), 0);
  if (chars < 40 * first.length) throw new Error('This PDF is a scan with no text layer. Run it through OCR first, then upload it again.');

  const key = (l: Line) => l.t.replace(/\d+/g, '#').toLowerCase();
  const seen = new Map<string, number>();
  const firstTitle = first[0].filter((l) => l.size > body * 1.25 && /[a-z]{3}/i.test(l.t)).sort((a, b) => b.size - a.size);
  const guess = firstTitle.length ? firstTitle.filter((l) => Math.abs(l.size - firstTitle[0].size) < 0.6).map((l) => l.t).join(' ') : '';
  const metaTitle = cleanText(String(info.Title ?? ''));
  const junk = !metaTitle || /^(untitled|microsoft word|document\d*|.*\.(docx?|indd|tex|pdf|qxd))/i.test(metaTitle);

  async function* sections(): AsyncGenerator<Section & { frac: number }> {
    let chapter = 0;
    let cur: Section = { title: '', chapter, blocks: [] };
    let count = 0, para = '', prev: Line | null = null, stop = false, skip = false;
    let headBuf: Line | null = null;
    const endPara = () => {
      const t = cleanText(para);
      para = '';
      const letters = t.replace(/[^a-zA-Z]/g, '').length;
      if (!t || skip || letters < t.length * 0.6 || t.length < 25) return; // formulae, table cells, stray numbers
      cur.blocks.push({ t });
      count += t.split(' ').length;
    };
    for (let from = 1; from <= doc.numPages && !stop; from += WINDOW) {
      const pages = from === 1 ? first : await windowLines(from);
      for (const p of pages) {
        const edge = new Set<Line>([...p.slice(0, 2), ...p.slice(-2), ...p.filter((l) => l.top || l.bottom)]);
        for (const l of edge) seen.set(key(l), (seen.get(key(l)) ?? 0) + 1);
        (p as any).edge = edge;
      }
      for (const p of pages) {
        const edge: Set<Line> = (p as any).edge;
        for (const l of p) {
          if (edge.has(l) && (/^[\divxlc.\s|·-]{1,9}$/i.test(l.t) || seen.get(key(l))! >= 3)) continue;
          if (l.size < body * 0.93) continue; // footnotes, superscripts
          const numbered = /^(chapter|part)\s+([\divxlc]+|one|two|three|four|five|six|seven|eight|nine|ten)\b|^\d{1,2}(\.\d{1,2}){0,2}\.?\s+[A-Z][\w-]+/i.test(l.t);
          const isHead = l.t.length < 90 && /[a-z]{3}/i.test(l.t) && !/[.,;]$/.test(l.t) &&
            (l.size > body * 1.14 || (numbered && (!prev || Math.abs(prev.y - l.y) > body * 1.5) && l.t.length < 60));
          if (isHead) {
            const joined = headBuf && Math.abs(headBuf.size - l.size) < 0.6 && headBuf.page === l.page && Math.abs(headBuf.y - l.y) < l.size * 1.9 && !para;
            if (!para && joined && cur.title && count === 0) { cur.title += ' ' + l.t; headBuf = l; prev = l; continue; }
            endPara();
            const big = l.size > body * 1.14 && !/^\d+\.\d/.test(l.t) || /^(chapter|part)\b/i.test(l.t) || /^\d{1,2}\.?\s/.test(l.t);
            if (/^\d*\.?\s*(references|bibliography|index|endnotes|works cited)$/i.test(l.t) && l.page > doc.numPages * 0.5) { stop = true; break; }
            if (big && count > 250) {
              yield { ...cur, frac: l.page / doc.numPages };
              cur = { title: '', chapter: ++chapter, blocks: [] };
              count = 0;
            }
            skip = isNoiseTitle(l.t);
            if (!skip) {
              if (count === 0 && big) cur.title = cleanText(l.t);
              else cur.blocks.push({ h: true, t: cleanText(l.t) });
            }
            headBuf = l; prev = l;
            continue;
          }
          headBuf = null;
          if (prev && para) {
            const gap = prev.y - l.y;
            const newPara = l.page === prev.page
              ? gap > l.size * 1.75 || (gap > 0 && l.x > prev.x + l.size * 0.8 && /[.!?:"”’)]$/.test(prev.t)) || (gap < -l.size && /[.!?]["”’)]?$/.test(prev.t))
              : /[.!?]["”’)]?$/.test(prev.t) && /^[A-Z“"•]/.test(l.t);
            if (newPara) endPara();
          }
          para = /[a-z]-$/.test(para) && /^[a-z]/.test(l.t) ? para.slice(0, -1) + l.t : para ? para + ' ' + l.t : l.t;
          prev = l;
          // Books without detectable headings still stream in chapter-sized pieces.
          if (count > 4500) {
            endPara();
            yield { ...cur, frac: l.page / doc.numPages };
            cur = { title: '', chapter: ++chapter, blocks: [] };
            count = 0;
          }
        }
        if (stop) break;
      }
    }
    endPara();
    if (count > 80) yield { ...cur, frac: 1 };
    await doc.loadingTask.destroy();
  }
  return { title: junk ? cleanText(guess) : metaTitle, author: cleanText(String(info.Author ?? '')), subjects: String(info.Subject ?? '') + ' ' + String(info.Keywords ?? ''), sections: sections() };
}
