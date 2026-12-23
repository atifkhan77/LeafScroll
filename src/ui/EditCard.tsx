import { useEffect, useId, useRef, useState } from 'react';
import type { Card } from '../types.ts';
import { CORE_MAX, TITLE_MAX, editCard } from '../store.ts';

/** Lets the reader repair a card in place. */
export function EditCard({ card, onDone }: { card: Card; onDone: () => void }) {
  const [title, setTitle] = useState(card.title);
  const [core, setCore] = useState(card.core);
  const id = useId();
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current!.focus({ preventScroll: true }), []);
  const ok = !!title.trim() && !!core.trim();
  return (
    <form class="editcard" aria-label="Edit card" onSubmit={(e: any) => { e.preventDefault(); if (ok) { editCard(card.id, title, core); onDone(); } }}
      onKeyDown={(e: any) => { if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); onDone(); } }}>
      <label for={id + 't'}>Title</label>
      <input ref={first} id={id + 't'} type="text" maxLength={TITLE_MAX} value={title} onInput={(e: any) => setTitle(e.target.value)} />
      <label for={id + 'c'}>Idea</label>
      <textarea id={id + 'c'} rows={5} maxLength={CORE_MAX} value={core} onInput={(e: any) => setCore(e.target.value)} />
      <p class="soft small">Your changes stay on this device, unless you share the book later.</p>
      <div class="row"><button class="btn main" disabled={!ok}>Save changes</button><button type="button" class="btn quiet" onClick={onDone}>Cancel</button></div>
    </form>
  );
}
