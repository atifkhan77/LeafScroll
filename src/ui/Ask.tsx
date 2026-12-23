import { useEffect, useRef, useState } from 'react';
import { S } from '../store.ts';
import { askTree, warmTree, type Match } from '../ask.ts';
import { inCrisis } from '../crisis.ts';
import { color } from './Idea.tsx';
import { Sheet } from './Sheets.tsx';

// The question lives only in this component's state. Never store, log or send it.
export function AskSheet({ onClose, onOpen }: { onClose: () => void; onOpen: (cardId: string) => void }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Match[] | null>(null);
  const [care, setCare] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const head = useRef<HTMLHeadingElement>(null);
  const opened = useRef<HTMLElement | null>(null);
  const empty = ![...S.nodes.keys()].some((id) => S.cards.has(id));
  // A leaf opened from here can be removed from the tree before the reader comes back.
  const shown = hits?.filter((m) => S.nodes.has(m.card.id)) ?? [];

  useEffect(() => { field.current?.focus(); warmTree(S.cards, S.nodes); }, []);
  // Focusing the outcome reads it aloud, scrolls to it and puts the phone keyboard away.
  useEffect(() => { if (hits) head.current?.focus(); }, [hits]);
  // When the leaf sheet closes, return to the result it came from, or to the heading if that leaf was removed.
  useEffect(() => {
    if (!opened.current) return;
    const f = requestAnimationFrame(() => {
      if (document.querySelectorAll('dialog[open]').length > 1) return;
      (opened.current?.isConnected ? opened.current : head.current)?.focus();
      opened.current = null;
    });
    return () => cancelAnimationFrame(f);
  });

  const look = (e?: any) => {
    e?.preventDefault();
    if (!q.trim()) return;
    const c = inCrisis(q);
    setCare(c);
    setHits(c ? [] : askTree(q.trim(), S.cards, S.nodes));
  };
  return (
    <Sheet title="Ask your tree" onClose={onClose}>
      {empty && !hits ? <p class="soft">This searches only the ideas you have planted, and there are none yet. Plant a few, then bring a question here.</p> : (
        <form onSubmit={look}>
          <label for="askq">What are you weighing up?</label>
          <textarea id="askq" ref={field} maxLength={400} autoComplete="off" aria-describedby="askp" value={q}
            onInput={(e: any) => { setQ(e.target.value); setHits(null); }}
            onKeyDown={(e: any) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) look(e); }} />
          <p id="askp" class="soft small askp">The search happens on this device, and your question is not saved.</p>
          <button class="btn main" disabled={!q.trim()}>Look in my tree</button>
        </form>
      )}
      {hits && (
        <section class="found">
          <h3 ref={head} tabIndex={-1}>{care ? 'This deserves a person, not a card.' : shown.length ? (shown.length > 1 ? `${shown.length} leaves from your tree` : 'One leaf from your tree') : hits.length ? 'No longer in your tree.' : 'Nothing in your tree fits this.'}</h3>
          {care && <p>If you might be in danger, please call your local emergency number now, or reach someone you trust. <a href="https://findahelpline.com" target="_blank" rel="noreferrer">findahelpline.com</a> lists free, confidential lines by country.</p>}
          {!hits.length && !care && <p class="soft">None of the ideas you have planted is close enough to be worth showing.</p>}
          {shown.length > 0 && (
            <ul>
              {shown.map(({ card, because }) => {
                const note = S.nodes.get(card.id)!.graft;
                return (
                  <li key={card.id}>
                    <button type="button" class="hit" style={color(card.pillar)} onClick={(e: any) => { opened.current = e.currentTarget; onOpen(card.id); }}>
                      <span class="hitname">{card.title}</span>{' '}
                      {note && <><span class="hitnote"><b>Your note:</b> {note}</span>{' '}</>}
                      <span>{card.core}</span>{' '}
                      <cite class="soft small">{S.books.get(card.bookId)?.title}</cite>{' '}
                      {because.length > 0 && <span class="soft small">Because you mentioned {because.join(', ')}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </Sheet>
  );
}
