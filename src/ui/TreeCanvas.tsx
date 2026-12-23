import { useEffect, useMemo, useRef } from 'react';
import type { Book, Card, Pillar, Vine } from '../types.ts';
import { PILLARS, PILLAR_IDS } from '../types.ts';
import { color } from './Idea.tsx';

export type LeafState = 'mine' | 'ghost' | 'both' | 'theirs';
export interface LeafItem { card: Card; state: LeafState; due?: boolean; note?: boolean }
const WIDE = { root: 24, pillar: 120, book: 356, leaf: 620, w: 960 }, TIGHT = { root: 16, pillar: 46, book: 78, leaf: 116, w: 384 }, ROW = 34;
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
/** Whole words where possible; a single overlong word is split. */
function wrap(s: string, n: number) {
  const out: string[] = [];
  for (let w of s.split(/\s+/)) {
    const last = out[out.length - 1];
    if (last !== undefined && last.length + 1 + w.length <= n) { out[out.length - 1] = last + ' ' + w; continue; }
    for (; w.length > n; w = w.slice(n)) out.push(w.slice(0, n));
    if (w) out.push(w);
  }
  return out;
}
/** Outline-style bend for phones: down from the parent, then across. */
const bend = (x1: number, y1: number, x2: number, y2: number) => `M${x1} ${y1} C${x1} ${y1 + (y2 - y1) * 0.8} ${x1} ${y2} ${x2} ${y2}`;
const curve = (x1: number, y1: number, x2: number, y2: number) => `M${x1} ${y1} C${x1 + (x2 - x1) * 0.5} ${y1} ${x1 + (x2 - x1) * 0.5} ${y2} ${x2} ${y2}`;

type Leaf = LeafItem & { y: number; by: number };
interface VineShape { id: string; name: string; from: string; to: string; d: string; lines: string[]; x: number; y: number }
const LINE = 16, UNDER = 12;

/** Wide: arcs beside the leaves, names in one column past every arc, so a name can only ever meet its own tendril. */
function wideVines(vines: Vine[], at: Map<string, Leaf>, h: number) {
  const x0 = WIDE.leaf + 256, lanes: [number, number][][] = [];
  const arcs = vines.map((v) => { const [a, b] = [at.get(v.a)!, at.get(v.b)!].sort((p, q) => p.y - q.y); return { v, a, b, lane: 0, lines: wrap(v.name, 32), y: 0 }; });
  // Short spans sit inside long ones; arcs that overlap take different lanes.
  for (const r of [...arcs].sort((p, q) => (p.b.y - p.a.y) - (q.b.y - q.a.y))) {
    let k = lanes.findIndex((l) => l.every(([t, b]) => r.b.y < t || r.a.y > b));
    if (k < 0) k = lanes.length < 6 ? lanes.push([]) - 1 : 5;
    lanes[k].push([r.a.y, r.b.y]);
    r.lane = k;
  }
  const col = x0 + 26 + lanes.length * 14 + 18;
  // Names start level with their arc, then move apart: down first, back up if they pass the bottom.
  arcs.sort((p, q) => p.a.y + p.b.y - q.a.y - q.b.y);
  const tall = (r: (typeof arcs)[number]) => r.lines.length * LINE + 8;
  h = Math.max(h, arcs.reduce((n, r) => n + tall(r), 40));
  let edge = 20;
  for (const r of arcs) { r.y = Math.max(edge, (r.a.y + r.b.y) / 2 + UNDER - tall(r) / 2); edge = r.y + tall(r); }
  edge = h - 10;
  for (const r of [...arcs].reverse()) { r.y = Math.min(r.y, edge - tall(r)); edge = r.y; }
  let w = WIDE.w;
  const shapes = arcs.map(({ v, a, b, lane, lines, y }): VineShape => {
    const out = 26 + lane * 14, c = x0 + out / 0.75, ya = a.y + UNDER, yb = b.y + UNDER, m = (ya + yb) / 2, ly = y + (lines.length * LINE + 8) / 2;
    w = Math.max(w, col + Math.max(...lines.map((l) => l.length)) * 7.2 + 16);
    return { id: v.id, name: v.name, from: a.card.title, to: b.card.title, lines, x: col, y: y + 16,
      d: `M${WIDE.leaf + 20} ${ya} H${x0} C${c} ${ya} ${c} ${yb} ${x0} ${yb} H${WIDE.leaf + 20} M${x0 + out} ${m} C${x0 + out + 10} ${m} ${col - 16} ${ly} ${col - 6} ${ly}` };
  });
  return { shapes, h, w };
}
/** Phone: there is no room beside the leaves, so the name gets its own rows under the upper leaf and the vine runs down the right edge. */
function tightVines(own: Map<string, Vine[]>, at: Map<string, Leaf>) {
  const shapes: VineShape[] = [], x = TIGHT.leaf;
  for (const [id, vs] of own) {
    const a = at.get(id)!;
    let y = a.y + 11;
    for (const v of vs) {
      const b = at.get(v.a === id ? v.b : v.a)!, lines = wrap(v.name, NAME), top = y + LINE;
      y += lines.length * LINE + 6;
      const edge = 380 - (shapes.length % 4) * 4.5, yb = b.y + UNDER;
      shapes.push({ id: v.id, name: v.name, from: a.card.title, to: b.card.title, lines, x: x + 22, y: top,
        d: `M${x + 4} ${a.y + 15} V${y - 8} Q${x + 4} ${y} ${x + 12} ${y} H${edge - 8} Q${edge} ${y} ${edge} ${y + 8} V${yb - 8} Q${edge} ${yb} ${edge - 8} ${yb} H${x + 20}` });
    }
  }
  return shapes;
}
const NAME = 32;

function layout(items: LeafItem[], tight: boolean, books: (id: string) => Book | undefined, named: Vine[] = []) {
  const by = new Map<Pillar, Map<string, LeafItem[]>>();
  for (const it of items) {
    const b = by.get(it.card.pillar) ?? by.set(it.card.pillar, new Map()).get(it.card.pillar)!;
    (b.get(it.card.bookId) ?? b.set(it.card.bookId, []).get(it.card.bookId)!).push(it);
  }
  const shown = new Set(items.map((i) => i.card.id)), vines = named.filter((v) => shown.has(v.a) && shown.has(v.b));
  const ends = new Map<string, Vine[]>(), own = new Map<string, Vine[]>(), placed = new Set<string>();
  if (tight) for (const v of vines) for (const id of [v.a, v.b]) (ends.get(id) ?? ends.set(id, []).get(id)!).push(v);
  let y = 30;
  const pillars: { id: Pillar; y: number; live: boolean; n: number }[] = [];
  const bks: { id: string; key: string; title: string; y: number; py: number; pillar: Pillar; live: boolean }[] = [];
  const leaves: Leaf[] = [];
  for (const p of PILLAR_IDS) {
    const m = by.get(p);
    if (!m) continue;
    const mine: typeof bks = [];
    const top = y;
    if (tight) y += ROW;
    let live = 0;
    for (const [id, ls] of m) {
      const y0 = y;
      if (tight) y += ROW - 4;
      const mid = tight ? y0 : y0 + ((ls.length - 1) * ROW) / 2;
      for (const l of ls) {
        leaves.push({ ...l, y, by: mid }); y += ROW;
        const mineNow = ends.get(l.card.id)?.filter((v) => !placed.has(v.id));
        if (mineNow?.length) { own.set(l.card.id, mineNow); for (const v of mineNow) { placed.add(v.id); y += wrap(v.name, NAME).length * LINE + 6; } }
      }
      const on = ls.some((l) => l.state === 'mine' || l.state === 'both');
      live += ls.filter((l) => l.state === 'mine' || l.state === 'both').length;
      mine.push({ id, key: p + id, title: books(id)?.title ?? 'Unknown book', y: mid, py: 0, pillar: p, live: on });
      y += 10;
    }
    const py = tight ? top : (mine[0].y + mine[mine.length - 1].y) / 2;
    mine.forEach((b) => (b.py = py));
    bks.push(...mine);
    pillars.push({ id: p, y: py, live: live > 0, n: live });
    y += 20;
  }
  const at = new Map(leaves.map((l) => [l.card.id, l])), side = !tight && vines.length ? wideVines(vines, at, y) : null;
  const h = Math.max(120, side?.h ?? y), w = tight ? TIGHT.w : side?.w ?? WIDE.w, shapes = side?.shapes ?? tightVines(own, at);
  const joined = new Set(vines.flatMap((v) => [v.a + v.b, v.b + v.a]));
  // Bridges: planted ideas in different pillars that share a concept. Each leaf keeps its strongest link only.
  const tags = new Map<string, typeof leaves>();
  const solid = leaves.filter((l) => l.state === 'mine' || l.state === 'both');
  for (const l of solid) for (const t of l.card.tags) (tags.get(t) ?? tags.set(t, []).get(t)!).push(l);
  const pairs = new Map<string, { a: (typeof leaves)[number]; b: (typeof leaves)[number]; n: number }>();
  for (const g of tags.values()) if (g.length < 12) for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
    if (g[i].card.pillar === g[j].card.pillar || joined.has(g[i].card.id + g[j].card.id)) continue;
    const k = g[i].card.id + g[j].card.id, e = pairs.get(k);
    e ? e.n++ : pairs.set(k, { a: g[i], b: g[j], n: 1 });
  }
  const deg = new Map<string, number>();
  const bridges = [...pairs.values()].sort((a, b) => b.n - a.n).filter(({ a, b }) => {
    const x = deg.get(a.card.id) ?? 0, z = deg.get(b.card.id) ?? 0;
    if (x > 0 && z > 0) return false;
    deg.set(a.card.id, x + 1); deg.set(b.card.id, z + 1);
    return true;
  });
  return { pillars, books: bks, leaves, bridges, vines: shapes, h, w, tight };
}

/** `vines` are private: only the reader's own tree passes them. Keep `items` and `vines` identity-stable, the drawing is rebuilt when they change. */
export function TreeCanvas({ items, vines, books, onTap }: { items: LeafItem[]; vines?: Vine[]; books: (id: string) => Book | undefined; onTap: (c: Card) => void }) {
  const L = useMemo(() => layout(items, matchMedia('(max-width: 700px)').matches, books, vines), [items, vines]);
  const tap = useRef(onTap);
  tap.current = onTap;
  const X = L.tight ? TIGHT : WIDE, link = L.tight ? bend : curve;
  const box = useRef<HTMLDivElement>(null), g = useRef<SVGGElement>(null);
  const view = useRef({ x: 0, y: 0, k: 1, set: false });
  const moved = useRef(false);

  // Pan and zoom write one transform straight to the DOM: no re-render per frame.
  const apply = () => { const v = view.current; g.current?.setAttribute('transform', `translate(${v.x} ${v.y}) scale(${v.k})`); };
  const zoomAt = (f: number, cx: number, cy: number) => {
    const v = view.current, k = Math.min(2.5, Math.max(0.15, v.k * f));
    v.x = cx - (cx - v.x) * (k / v.k); v.y = cy - (cy - v.y) * (k / v.k); v.k = k;
    apply();
  };
  const fit = () => {
    const r = box.current!.getBoundingClientRect(), v = view.current;
    // Never fit so tightly that labels become unreadable; pan covers the rest.
    v.k = L.tight ? Math.min(1.3, r.width / L.w) : Math.max(0.85, Math.min(1.15, r.width / L.w, r.height / L.h));
    v.x = r.width > L.w * v.k ? (r.width - L.w * v.k) / 2 : L.tight ? 0 : 8;
    const first = L.pillars.find((p) => p.live) ?? L.pillars[0];
    v.y = r.height > L.h * v.k ? (r.height - L.h * v.k) / 2 : Math.min(0, Math.max(r.height - L.h * v.k, (L.tight ? 24 : r.height / 2) - (first?.y ?? 0) * v.k));
    apply();
  };
  useEffect(() => { if (!view.current.set) { fit(); view.current.set = true; } else apply(); }, [L]);
  useEffect(() => {
    const el = box.current!, pts = new Map<number, { x: number; y: number }>();
    let dist = 0, travel = 0;
    const pos = (e: PointerEvent | WheelEvent) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const down = (e: PointerEvent) => { if ((e.target as Element).closest('.zoom')) return; pts.set(e.pointerId, pos(e)); travel = 0; moved.current = false; dist = 0; };
    const move = (e: PointerEvent) => {
      const o = pts.get(e.pointerId);
      if (!o) return;
      const p = pos(e);
      if (pts.size === 1) {
        view.current.x += p.x - o.x; view.current.y += p.y - o.y;
        travel += Math.abs(p.x - o.x) + Math.abs(p.y - o.y);
        if (travel > 8) moved.current = true;
        apply();
      }
      pts.set(e.pointerId, p);
      if (pts.size === 2) {
        moved.current = true;
        const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (dist) zoomAt(d / dist, (a.x + b.x) / 2, (a.y + b.y) / 2);
        dist = d;
      }
    };
    const up = (e: PointerEvent) => { pts.delete(e.pointerId); dist = 0; };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = pos(e);
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.01), p.x, p.y);
      else { view.current.x -= e.deltaX; view.current.y -= e.deltaY; apply(); }
    };
    el.addEventListener('pointerdown', down); addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => { el.removeEventListener('pointerdown', down); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); el.removeEventListener('wheel', wheel); };
  }, []);
  const mid = (f: number) => () => { const r = box.current!.getBoundingClientRect(); zoomAt(f, r.width / 2, r.height / 2); };
  const rootY = L.tight ? 6 : L.h / 2;
  const word = { mine: 'planted', both: 'planted by both', ghost: 'not planted', theirs: 'only in their tree' };

  // The store re-renders the app on every change; the same vnodes let Preact skip hundreds of leaves when the tree did not change.
  const drawing = useMemo(() => (
    <>
      {L.pillars.map((p) => <path key={p.id} class={'e' + (p.live ? '' : ' g')} style={color(p.id)} d={link(L.tight ? X.root : X.root + 8, rootY, X.pillar - 8, p.y)} />)}
      {L.books.map((b) => <path key={b.key} class={'e' + (b.live ? '' : ' g')} style={color(b.pillar)} d={link(L.tight ? X.pillar - 2 : X.pillar + 18 + PILLARS[b.pillar].length * 8.7, b.py + (L.tight ? 6 : 0), X.book - 6, b.y)} />)}
      {L.leaves.map((l) => <path key={l.card.id} class={'e' + (l.state === 'mine' || l.state === 'both' ? '' : ' g')} style={color(l.card.pillar)} d={link(L.tight ? X.book + 4 : X.book + 8 + clip(books(l.card.bookId)?.title ?? '', 29).length * 6.9, l.by + (L.tight ? 9 : 0), X.leaf - 6, l.y)} />)}
      {!L.tight && L.bridges.map(({ a, b }) => <path key={a.card.id + b.card.id} class="bridge" d={`M${X.leaf + 250} ${a.y} C${X.leaf + 320} ${a.y} ${X.leaf + 320} ${b.y} ${X.leaf + 250} ${b.y}`} />)}
      {L.vines.map((v) => (
        <g key={v.id} role="img" aria-label={`Vine: ${v.name}. Joins ${v.from} and ${v.to}`}>
          <path class="vine" d={v.d} />
          <text class="vinename" y={v.y}>{v.lines.map((t, i) => <tspan key={i} x={v.x} dy={i ? LINE : 0}>{i < v.lines.length - 1 ? t + ' ' : t}</tspan>)}</text>
        </g>
      ))}
      <circle cx={X.root} cy={rootY} r="9" fill="var(--accent)" />
      {L.pillars.map((p) => (
        <g key={p.id} class="p" style={color(p.id)}>
          <circle cx={X.pillar - 2} cy={p.y} r="6" fill={p.live ? 'var(--c)' : 'var(--bg)'} stroke={p.live ? 'none' : 'var(--soft)'} strokeDasharray="2.5 2.5" />
          <text x={X.pillar + 10} y={p.y + 5} style={p.live ? undefined : { fill: 'var(--soft)' }}>{PILLARS[p.id]}</text>
        </g>
      ))}
      {L.books.map((b) => <g key={b.key} class="b"><text x={X.book} y={b.y + 4}>{clip(b.title, 29)}</text></g>)}
      {L.leaves.map((l) => (
        <g key={l.card.id} class={'n' + (l.state === 'ghost' || l.state === 'theirs' ? ' g' : l.state === 'both' ? ' both' : '') + (l.due ? ' due' : '')} style={color(l.card.pillar)} role="button" {...{ tabindex: 0 }}
          aria-label={`${l.card.title}, ${word[l.state]}${l.note ? ', has your note' : ''}${l.due ? ', ready to revisit' : ''}`} transform={`translate(${X.leaf} ${l.y})`}
          onClick={() => { if (!moved.current) tap.current(l.card); }} onKeyDown={(e: any) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap.current(l.card); } }}>
          <rect class="hit" x="-8" y={-ROW / 2} width="268" height={ROW} />
          {l.due && <circle class="ring" cx="4.5" cy="-.5" r="13" />}
          <path class="lf" transform="translate(-5 -10) scale(.56)" d="M2 32 C2 12 14 3 32 2 C32 20 22 32 2 32 Z" />
          <text x="20" y="4">{clip(l.card.title, l.note ? 31 : 33)}{l.note && <tspan class="note" dx="4">*</tspan>}</text>
        </g>
      ))}
    </>
  ), [L]);

  return (
    <div class="canvas" ref={box}>
      <svg role="group" aria-label="Knowledge tree">
        <g ref={g} class={L.tight ? 'tight' : undefined}>
          {drawing}
        </g>
      </svg>
      <div class="zoom">
        <button class="btn" aria-label="Zoom out" onClick={mid(1 / 1.3)}>−</button>
        <button class="btn" aria-label="Zoom in" onClick={mid(1.3)}>+</button>
        <button class="btn" aria-label="Reset view" onClick={fit}><svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M2 6V2h4M12 2h4v4M16 12v4h-4M6 16H2v-4" /></svg></button>
      </div>
    </div>
  );
}
