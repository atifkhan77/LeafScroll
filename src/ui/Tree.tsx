import { useEffect, useMemo, useState } from 'react';
import type { Book, Card } from '../types.ts';
import { PILLARS, PILLAR_IDS } from '../types.ts';
import { S, plant, toast, addForeign } from '../store.ts';
import { seasonLine, seasonOf } from '../seasons.ts';
import { compare, makeLink, readLink, type Theirs } from '../share.ts';
import { TreeCanvas, type LeafItem } from './TreeCanvas.tsx';

/** Planted leaves plus a few ghosts: up to two per book you have started, one per pillar you have not. */
function withGhosts(now: number): LeafItem[] {
  const out: LeafItem[] = [], ghosts = new Map<string, number>(), live = new Set<string>(), started = new Set<string>();
  for (const [id, n] of S.nodes) {
    const c = S.cards.get(id);
    if (!c) continue;
    out.push({ card: c, state: 'mine', due: seasonOf(n, now) === 'due', note: !!n.graft }); live.add(c.pillar); started.add(c.bookId);
  }
  const rest = [...S.cards.values()].filter((c) => !S.nodes.has(c.id)).sort((a, b) => a.order - b.order);
  for (const c of rest) {
    const key = started.has(c.bookId) ? c.bookId : !live.has(c.pillar) ? c.pillar : '';
    if (!key) continue;
    const n = ghosts.get(key) ?? 0;
    if (n >= (started.has(c.bookId) ? 2 : 1)) continue;
    ghosts.set(key, n + 1);
    out.push({ card: c, state: 'ghost' });
  }
  return out;
}

export async function shareTree() {
  if (!S.nodes.size) return toast('Plant an idea first, then share your tree.');
  const { url, dropped } = await makeLink();
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: 'Compare trees on LeafScroll', url });
    else { await navigator.clipboard.writeText(url); toast(dropped ? `Link copied. It holds 60 of your own ideas; ${dropped} did not fit.` : 'Link copied. Anyone who opens it can compare trees with you.'); }
  } catch (e: any) { if (e?.name !== 'AbortError') toast('The link could not be copied. Check clipboard permission.'); }
}

export function Tree({ onTap, onAsk }: { onTap: (id: string) => void; onAsk: () => void }) {
  // Reviews and notes replace a node without changing the map's size, so the key spells out what each leaf shows.
  const now = Date.now();
  let leaves = '', names = '', due = false, note = false;
  for (const [id, v] of S.nodes) {
    const d = seasonOf(v, now) === 'due';
    leaves += id + (d ? '!' : '') + (v.graft ? '*' : ' ');
    if (S.cards.has(id)) { due ||= d; note ||= !!v.graft; }
  }
  for (const v of S.vines.values()) names += v.id + v.name + '\n';
  const items = useMemo(() => withGhosts(now), [leaves, S.cards.size, S.edits]);
  const vines = useMemo(() => [...S.vines.values()], [names]);
  const vine = vines.some((v) => S.nodes.has(v.a) && S.nodes.has(v.b) && S.cards.has(v.a) && S.cards.has(v.b));
  const n = S.nodes.size;
  return (
    <div class="tree">
      <header class="treebar">
        <div><h1>Your tree</h1><p class="soft small">{n ? `${n} idea${n > 1 ? 's' : ''} planted. ${seasonLine(S.nodes, now) || 'Dashed leaves are waiting.'}` : 'Nothing planted yet. Tap a dashed leaf to begin.'}</p></div>
        <div class="row"><a class="btn slim" href="#list">Search leaves</a><button class="btn slim" onClick={onAsk}>Ask your tree</button><button class="btn slim" onClick={shareTree}>Share and compare</button></div>
        {(due || vine || note) && <p class="key treekey">{due && <span><i class="kd" />Ready to revisit</span>}{vine && <span><i class="kv" />Named vine</span>}{note && <span><b aria-hidden="true">*</b>Your note</span>}</p>}
      </header>
      <TreeCanvas items={items} vines={vines} books={(id) => S.books.get(id)} onTap={(c) => onTap(c.id)} />
    </div>
  );
}

export function Compare({ code, load, onTap }: { code: string; load?: () => Promise<Theirs>; onTap: (id: string) => void }) {
  const [t, setT] = useState<Theirs | null>(null);
  const [bad, setBad] = useState(false);
  useEffect(() => { setT(null); setBad(false); (load ? load() : readLink(code)).then(setT, () => setBad(true)); }, [code]);
  const items = useMemo<LeafItem[]>(() => {
    if (!t) return [];
    const th = new Set(t.cards.map((c) => c.id));
    const mine = [...S.nodes.keys()].map((id) => S.cards.get(id)).filter((c): c is Card => !!c);
    return [...mine.map((card) => ({ card, state: th.has(card.id) ? 'both' : 'mine' }) as LeafItem), ...t.cards.filter((c) => !S.nodes.has(c.id)).map((card) => ({ card, state: 'theirs' }) as LeafItem)];
  }, [t, S.nodes.size]);
  if (bad) return <div class="wrap"><h1>This link is incomplete</h1><p class="soft">Part of it may have been cut off when it was sent. Ask for it again.</p><p style={{ marginTop: 20 }}><a class="btn" href="#tree">Go to your tree</a></p></div>;
  if (!t) return null;
  const r = compare(new Set(S.nodes.keys()), new Set(t.cards.map((c) => c.id)));
  const gaps = PILLAR_IDS.map((p) => [p, t.cards.filter((c) => c.pillar === p && !S.nodes.has(c.id)).length] as const).sort((a, b) => b[1] - a[1])[0];
  const book = (id: string): Book | undefined => S.books.get(id) ?? t.books.get(id);
  return (
    <div class="tree">
      <header class="treebar"><h1>You and {t.name}</h1><a class="btn slim" href="#tree">Close</a></header>
      <TreeCanvas items={items} books={book} onTap={(c) => { addForeign(c, book(c.bookId)); onTap(c.id); }} />
      <div class="overlap" style={{ paddingTop: 12 }}>
        <div class="meter"><i style={{ width: r.overlap + '%' }} /></div>
        <p><b>{r.overlap}% overlap.</b> {r.shared} shared idea{r.shared === 1 ? '' : 's'}{gaps[1] > 0 && `, ${gaps[1]} new ${PILLARS[gaps[0]]} ${gaps[1] > 1 ? 'leaves' : 'leaf'} to explore`}.</p>
        <p class="key"><span><i style={{ background: 'var(--accent)' }} />Both of you</span><span><i style={{ border: '1.5px dashed var(--soft)' }} />Only {t.name}</span><span><i style={{ background: 'var(--phil)' }} />Only you, in its topic colour</span></p>
      </div>
    </div>
  );
}
export { plant };
