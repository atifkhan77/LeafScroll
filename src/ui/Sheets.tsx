import { useEffect, useRef, useState } from 'react';
import type { TakeTag } from '../types.ts';
import { S, addTake, attachTake, uproot } from '../store.ts';
import { cloud } from '../cloud.ts';
import { Idea, color } from './Idea.tsx';

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: any }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!, from = document.activeElement as HTMLElement | null;
    d.showModal();
    // The dialog is already detached when this runs, so the browser no longer hands focus back by itself.
    return () => { d.close(); if (from?.isConnected && (!document.activeElement || document.activeElement === document.body)) from.focus({ preventScroll: true }); };
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e: any) => { e.preventDefault(); onClose(); }} onClick={(e: any) => { if (e.target === ref.current) onClose(); }}>
      <div class="sheet"><div class="sheethead"><b>{title}</b><button class="btn slim" onClick={onClose}>Close</button></div>{children}</div>
    </dialog>
  );
}

export function CardSheet({ id, onClose, onTakes }: { id: string; onClose: () => void; onTakes: () => void }) {
  const c = S.cards.get(id);
  if (!c) return null;
  return (
    <Sheet title={S.nodes.has(id) ? 'In your tree' : 'Not planted yet'} onClose={onClose}>
      <div style={color(c.pillar)}><Idea card={c} onTakes={onTakes} onGone={onClose}>{S.nodes.has(id) && <button class="btn quiet" onClick={() => { uproot(id); onClose(); }}>Remove from tree</button>}</Idea></div>
    </Sheet>
  );
}

const TAGS: [TakeTag, string][] = [['contradiction', 'Contradiction'], ['nuance', 'Nuance'], ['book-link', 'Book Link'], ['example', 'Real-World Example']];
export function TakesSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const [tag, setTag] = useState<TakeTag>('nuance');
  const [body, setBody] = useState('');
  useEffect(() => { cloud.loadTakes(id); }, [id]);
  const node = S.nodes.get(id);
  const list = S.takes.filter((t) => t.cardId === id).sort((a, b) => b.helpful - a.helpful || b.at - a.at);
  const post = (e: any) => {
    e.preventDefault();
    if (!body.trim()) return;
    const t = { id: crypto.randomUUID(), cardId: id, tag, body: body.trim(), by: 'You', helpful: 0, at: Date.now(), mine: true };
    addTake(t);
    cloud.postTake(t);
    setBody('');
  };
  return (
    <Sheet title="Counter-takes" onClose={onClose}>
      {list.map((t) => (
        <div class="take" key={t.id}>
          <p><b>{TAGS.find(([k]) => k === t.tag)![1]}.</b> {t.body}</p>
          <div class="row small soft" style={{ marginTop: 6 }}>
            <span>{t.by}{t.helpful ? `, insightful to ${t.helpful}` : ''}{cloud.takeState(t.id) && `. ${cloud.takeState(t.id)}.`}</span>
            {cloud.user && !t.mine && !t.id.startsWith('ed-') && <button class="btn quiet slim" onClick={() => cloud.vote(t)}>Insightful</button>}
            {node && <button class="btn quiet slim" onClick={() => attachTake(id, node.takeId === t.id ? undefined : t.id)}>{node.takeId === t.id ? 'Detach from my leaf' : 'Attach to my leaf'}</button>}
          </div>
        </div>
      ))}
      <form onSubmit={post}>
        <label for="tk">{list.length ? 'Add yours' : 'Where does this idea break, bend or connect?'}</label>
        <select value={tag} aria-label="Kind of counter-take" onChange={(e: any) => setTag(e.target.value)}>{TAGS.map(([k, n]) => <option value={k} key={k}>{n}</option>)}</select>
        <textarea id="tk" style={{ marginTop: 8 }} maxLength={600} value={body} onInput={(e: any) => setBody(e.target.value)} />
        <div class="row" style={{ marginTop: 10 }}><button class="btn main" disabled={!body.trim()}>Add counter-take</button><span class="soft small">{cloud.user ? 'Visible to others if the card is shared.' : 'Saved on this device only.'}</span></div>
      </form>
    </Sheet>
  );
}
