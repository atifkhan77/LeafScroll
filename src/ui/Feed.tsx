import { useEffect, useLayoutEffect, useRef } from 'react';
import { S, activeDeck, closeSide, openBook, bookCards, setPos } from '../store.ts';
import { Idea, color } from './Idea.tsx';

function Stem({ grown, last }: { grown: boolean; last?: boolean }) {
  return (
    <svg preserveAspectRatio="none" viewBox="0 0 60 100" aria-hidden="true">
      <path class={'line' + (grown ? ' grown' : '')} vectorEffect="non-scaling-stroke" d={last ? 'M22 0 C22 25 22 30 22 45' : 'M22 0 C10 30 34 65 22 100'} />
    </svg>
  );
}

export function Feed({ onTakes }: { onTakes: (id: string) => void }) {
  const deck = activeDeck()!;
  const ref = useRef<HTMLDivElement>(null);
  const cards = deck.ids.map((id) => S.cards.get(id)!).filter(Boolean);
  const book = deck.bookId ? S.books.get(deck.bookId) : null;

  useLayoutEffect(() => {
    const el = ref.current!;
    (el.children[deck.pos] as HTMLElement)?.scrollIntoView({ behavior: 'instant' as ScrollBehavior });
  }, [deck]);
  useEffect(() => {
    const el = ref.current!;
    const io = new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting) setPos([...el.children].indexOf(e.target));
    }, { root: el, rootMargin: '-50% 0px -49% 0px' });
    [...el.children].forEach((c) => io.observe(c));
    const key = (e: KeyboardEvent) => {
      if (/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName) || document.querySelector('dialog[open]')) return;
      const d = e.key === 'ArrowDown' || e.key === 'j' ? 1 : e.key === 'ArrowUp' || e.key === 'k' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      el.children[Math.max(0, Math.min(el.children.length - 1, activeDeck()!.pos + d))]?.scrollIntoView({ behavior: 'smooth' });
    };
    addEventListener('keydown', key);
    return () => { io.disconnect(); removeEventListener('keydown', key); };
  }, [deck, cards.length]);

  const more = book ? bookCards(book.id).filter((c) => !S.seen[c.id] && !S.nodes.has(c.id) && !deck.ids.includes(c.id)).length : 0;
  const n = deck.planted;
  return (
    <>
      <div class="bar">
        <span>{deck.pos < cards.length ? `${deck.pos + 1} of ${cards.length}` : 'Done'}{book ? ` from ${book.title.length > 34 ? book.title.slice(0, 32) + '…' : book.title}` : deck.pos === 0 ? ` ideas today, about ${Math.max(2, Math.round(cards.length / 2))} min` : ''}</span>
        {book && <button class="btn slim" onClick={closeSide}>Back to today</button>}
      </div>
      <div class="feed" ref={ref} tabIndex={-1}>
        {cards.map((c, i) => (
          <article class="slide" key={c.id} style={color(c.pillar)} aria-label={c.title}>
            <div class="stem"><Stem grown={i <= deck.pos} /></div>
            <Idea card={c} ask={i % 3 === 2 && !!c.quiz} onTakes={() => onTakes(c.id)} />
          </article>
        ))}
        <section class="slide" key="end">
          <div class="stem"><Stem grown={deck.pos >= cards.length} last /></div>
          <div class="end">
            <h2>{book ? 'End of this set.' : 'That’s all for today.'}</h2>
            <p>{n ? `You planted ${n} new idea${n > 1 ? 's' : ''}. ` : 'Nothing planted this time, and that’s fine. '}{book ? (more ? `${more} more wait in this book.` : 'You’ve reached the end of this book.') : 'A new set arrives tomorrow.'}</p>
            <div class="row">
              <a class="btn main" href="#tree">See your tree</a>
              {book && more > 0 && <button class="btn" onClick={() => openBook(book.id)}>Next {Math.min(8, more)} ideas</button>}
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
