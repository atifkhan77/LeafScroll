// EPUB reader for a Web Worker. DOMParser is unavailable in workers, so markup is
// tokenised with a small scanner. Files inflate one at a time: chapter 1 never
// waits for chapter 40.
import { unzipSync, strFromU8 } from 'fflate';
import type { Section } from '../types.ts';
import { cleanText } from './text.ts';

const MAX_ENTRY = 24 * 1024 * 1024;
const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç',
  ouml: 'ö', uuml: 'ü', auml: 'ä', szlig: 'ß', shy: '', copy: '©', deg: '°', times: '×', bull: '•',
};
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, e: string) => {
    if (e[0] !== '#') return NAMED[e] ?? all;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  });
}
const attr = (tag: string, name: string) =>
  decodeEntities(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)?.slice(1).find((x) => x != null) ?? '');

const NOISE = /^(the )?(table of )?(contents|copyright|title page|half.?title|cover|dedication|acknowledge?ments?|about the (author|publisher|translator)s?|also by|other books|by the same author|praise for|index|bibliography|references|notes|endnotes|footnotes|glossary|permissions|credits|colophon|further reading|newsletter|illustrations|list of|transcriber|the full project gutenberg|project gutenberg|start of|appendix [a-z]?:? ?(notes|sources))/i;
export const isNoiseTitle = (s: string) => NOISE.test(s.trim());

const BLOCK = /^(p|div|h[1-6]|li|blockquote|section|article|tr|td|dd|dt|br|hr|figure|figcaption|pre|body|header|footer|aside)$/;

/** XHTML string to headings + paragraphs. */
export function htmlToBlocks(html: string): { h: number; t: string }[] {
  html = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(head|script|style|svg|nav|table|math)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<sup\b[^>]*>[\s\S]{0,200}?<\/sup\s*>/gi, '')
    .replace(/<a\b[^>]*(?:noteref|footnote)[^>]*>[\s\S]{0,80}?<\/a\s*>/gi, '');
  const out: { h: number; t: string }[] = [];
  let buf = '';
  let h = 0;
  const flush = () => {
    const t = cleanText(decodeEntities(buf));
    buf = '';
    if (t) out.push({ h, t });
  };
  const re = /<(\/?)([a-zA-Z][\w:-]*)[^>]*>|([^<]+)|</g;
  for (let m; (m = re.exec(html)); ) {
    if (m[3]) { buf += m[3]; continue; }
    if (!m[2]) continue;
    const name = m[2].toLowerCase();
    if (!BLOCK.test(name)) continue;
    if (name === 'br') { buf += ' '; continue; }
    flush();
    h = /^h[1-6]$/.test(name) && !m[1] ? Number(name[1]) : 0;
  }
  flush();
  return out;
}

export interface Parsed { title: string; author: string; subjects: string; sections: Generator<Section & { frac: number }> }

export function parseEpub(data: Uint8Array): Parsed {
  const names: string[] = [];
  const read = (want: (n: string) => boolean) =>
    unzipSync(data, {
      filter: (f) => {
        if (!want(f.name)) return false;
        if (f.originalSize > MAX_ENTRY) throw new Error('This EPUB contains a file that is too large to open safely.');
        return true;
      },
    });
  let boot: Record<string, Uint8Array>;
  try {
    boot = read((n) => { names.push(n); return n === 'META-INF/container.xml' || n === 'META-INF/encryption.xml'; });
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('This EPUB')) throw e;
    throw new Error('This file is not a readable EPUB. It may be damaged or incompletely downloaded.');
  }
  const enc = boot['META-INF/encryption.xml'];
  if (enc && /EncryptionMethod[^>]*Algorithm="(?!http:\/\/(www\.idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc#RC))/i.test(strFromU8(enc))) {
    throw new Error('This EPUB is DRM-protected, so its text cannot be read. Try a DRM-free copy.');
  }
  const container = boot['META-INF/container.xml'];
  const opfPath = container ? attr(/<(?:\w+:)?rootfile\b[^>]*>/i.exec(strFromU8(container))?.[0] ?? '', 'full-path') : names.find((n) => n.endsWith('.opf')) ?? '';
  const opfRaw = opfPath && read((n) => n === opfPath)[opfPath];
  if (!opfRaw) throw new Error('This EPUB has no package file, so its chapters cannot be found.');
  const opf = strFromU8(opfRaw);
  const meta = (t: string) => cleanText(decodeEntities((new RegExp(`<dc:${t}\\b[^>]*>([\\s\\S]*?)</dc:${t}>`, 'i').exec(opf)?.[1] ?? '').replace(/<[^>]+>/g, '')));
  const subjects = [...opf.matchAll(/<dc:subject\b[^>]*>([\s\S]*?)<\/dc:subject>/gi)].map((m) => m[1]).join(' ');

  const base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
  const items = new Map<string, { href: string; props: string }>();
  for (const [tag] of opf.matchAll(/<(?:\w+:)?item\b[^>]*>/gi)) items.set(attr(tag, 'id'), { href: attr(tag, 'href'), props: attr(tag, 'properties') });
  const spine: string[] = [];
  for (const [tag] of opf.matchAll(/<(?:\w+:)?itemref\b[^>]*>/gi)) {
    const it = items.get(attr(tag, 'idref'));
    if (!it || /\bnav\b/.test(it.props) || attr(tag, 'linear') === 'no') continue;
    const parts: string[] = [];
    let href = it.href.split('#')[0];
    try { href = decodeURIComponent(href); } catch { /* keep raw */ }
    for (const p of (base + href).split('/')) p === '..' ? parts.pop() : p !== '.' && parts.push(p);
    spine.push(parts.join('/'));
  }

  function* sections(): Generator<Section & { frac: number }> {
    let chapter = 0;
    let cur: Section = { title: '', chapter, blocks: [] };
    let count = 0;
    let skip = false;
    const ready = () => count > 150 && !skip;
    for (let i = 0; i < spine.length; i++) {
      const raw = read((n) => n === spine[i])[spine[i]];
      if (!raw) continue;
      const blocks = htmlToBlocks(strFromU8(raw));
      const body = blocks.reduce((a, b) => a + b.t.length, 0);
      // A new file is a new chapter unless it is a continuation with no heading.
      for (let j = 0; j < blocks.length; j++) {
        const b = blocks[j];
        if (b.h === 1 || b.h === 2 || (b.h === 3 && j < 3)) {
          if (count > 150) {
            if (ready()) { yield { ...cur, frac: i / spine.length }; chapter++; }
            cur = { title: '', chapter, blocks: [] };
            count = 0;
          }
          skip = isNoiseTitle(b.t);
          if (skip) { cur = { title: '', chapter, blocks: [] }; count = 0; }
          else cur.title = cur.title && count === 0 && cur.title.length < 40 ? `${cur.title}: ${b.t}` : b.t;
          continue;
        }
        if (skip) continue;
        if (j === 0 && isNoiseTitle(b.t) && body < 6000) { skip = true; continue; }
        cur.blocks.push(b.h ? { h: true, t: b.t } : { t: b.t });
        if (!b.h) count += b.t.split(' ').length;
      }
    }
    if (ready()) yield { ...cur, frac: 1 };
  }
  return { title: meta('title'), author: meta('creator'), subjects, sections: sections() };
}
