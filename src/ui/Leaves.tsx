import { useState } from 'react';
import type { Pillar } from '../types.ts';
import { PILLARS, PILLAR_IDS } from '../types.ts';
import { S } from '../store.ts';
import { whenLine } from '../seasons.ts';
import { findLeaves, type Filter } from '../search.ts';
import { color } from './Idea.tsx';

const NONE: Filter = { text: '', pillar: '', bookId: '', noted: false };
let last = NONE; // kept while the app is open, so coming back from another tab keeps the search

/** The tree as a plain list: quicker to search, and easier with a screen reader. */
export function Leaves({ onTap }: { onTap: (id: string) => void }) {
  const [f, setF] = useState(last);
  const set = (p: Partial<Filter>) => setF((last = { ...f, ...p }));
  const all = findLeaves(S.cards, S.books, S.nodes, NONE), found = findLeaves(S.cards, S.books, S.nodes, f), now = Date.now();
  const books = [...new Map(all.flatMap((l) => (l.book ? [[l.book.id, l.book.title] as const] : [])))].sort((a, b) => a[1].localeCompare(b[1]));
  const pillars = PILLAR_IDS.filter((p) => all.some((l) => l.card.pillar === p));
  const filtered = !!(f.text.trim() || f.pillar || f.bookId || f.noted);
  return (
    <div class="page"><div class="wrap leaves">
      <div class="row head"><h1>Your leaves</h1><a class="btn slim" href="#tree">Back to tree</a></div>
      {!all.length ? <p class="soft">Nothing planted yet. <a href="#today">Read today’s ideas</a></p> : (
        <>
          <div role="search">
            <label for="lq">Search your leaves</label>
            <input id="lq" type="search" autoComplete="off" placeholder="A word, a book, or part of your note" value={f.text} onInput={(e: any) => set({ text: e.target.value })} />
            <div class="filters">
              <select aria-label="Subject" value={f.pillar} onChange={(e: any) => set({ pillar: e.target.value as Pillar | '' })}><option value="">All subjects</option>{pillars.map((p) => <option key={p} value={p}>{PILLARS[p]}</option>)}</select>
              <select aria-label="Book" value={f.bookId} onChange={(e: any) => set({ bookId: e.target.value })}><option value="">All books</option>{books.map(([id, t]) => <option key={id} value={id}>{t}</option>)}</select>
              <label class="tick"><input type="checkbox" checked={f.noted} onChange={(e: any) => set({ noted: e.target.checked })} />Has a note</label>
            </div>
          </div>
          <div class="row count"><p class="soft small" role="status">{filtered ? `${found.length} of ${all.length} leaves` : `${all.length} ${all.length === 1 ? 'leaf' : 'leaves'}`}</p>{filtered && <button class="btn quiet slim" onClick={() => set(NONE)}>Clear</button>}</div>
          {!found.length && <p>No leaf matches. Try fewer words or another filter.</p>}
          <ul class="leaflist">
            {found.map(({ card, node, book }) => (
              <li key={card.id} style={color(card.pillar)}>
                <button onClick={() => onTap(card.id)}>
                  <b>{card.title}</b>
                  <span class="core2">{card.core}</span>
                  {node.graft && <span class="mine">Your note: {node.graft}</span>}
                  <span class="soft small">{PILLARS[card.pillar]}{book && `. ${book.title}`}. {whenLine(node, now)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div></div>
  );
}
