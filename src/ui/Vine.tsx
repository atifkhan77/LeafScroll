import { useEffect, useId, useRef, useState } from 'react';
import type { Card } from '../types.ts';
import type { Pair } from '../vine.ts';
import { S, cutVine, nameVine } from '../store.ts';
import { LEAF, color } from './Idea.tsx';
import { Sheet } from './Sheets.tsx';

/** The first sentence if it is short enough, otherwise a cut at a word. */
function brief(t: string, max = 120) {
  const first = t.match(/^.{30,}?[.!?](?=\s|$)/)?.[0] ?? t;
  return first.length <= max ? first : t.slice(0, max).replace(/[\s,;:.–—-]*\s\S*$/, '') + '…';
}

/** Phones draw the keyboard over a bottom sheet, so lift the dialog to sit on top of it. */
function useAboveKeyboard(ref: { current: HTMLElement | null }) {
  useEffect(() => {
    const vv = window.visualViewport, d = ref.current?.closest('dialog');
    if (!vv || !d) return;
    const fit = () => {
      const gap = document.documentElement.clientHeight - vv.height - vv.offsetTop;
      const up = gap > 80 && vv.scale < 1.05; // smaller gaps are browser bars, a larger scale is pinch zoom
      d.style.marginBottom = up ? gap + 'px' : '';
      d.style.maxHeight = up ? vv.height - 12 + 'px' : '';
    };
    fit();
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); };
  }, []);
}

export function VineSheet({ pair, onClose }: { pair: Pair; onClose: () => void }) {
  const a = S.cards.get(pair.a), b = S.cards.get(pair.b);
  const gone = !a || !b;
  useEffect(() => { if (gone) onClose(); }, [gone]);
  return gone ? null : <Naming pair={pair} a={a} b={b} onClose={onClose} />;
}

function Naming({ pair, a, b, onClose }: { pair: Pair; a: Card; b: Card; onClose: () => void }) {
  const [name, setName] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const id = useId();
  useAboveKeyboard(form);
  // With a touch screen, focusing would raise the keyboard over the leaves before they are read.
  useEffect(() => { if (matchMedia('(hover: hover) and (pointer: fine)').matches) form.current?.querySelector('input')?.focus(); }, []);
  const save = (e: any) => {
    e.preventDefault();
    if (!name.trim()) return;
    nameVine(pair, name);
    onClose();
  };
  return (
    <Sheet title="Two leaves touch" onClose={onClose}>
      <p class="soft">Different books, one shared thread: <b class="vtag">{pair.tag}</b></p>
      <svg class="twine" viewBox="0 0 346 62" aria-hidden="true">
        <defs><linearGradient id={id} gradientUnits="userSpaceOnUse" x1="84" x2="262" y1="0" y2="0"><stop offset=".1" style={{ stopColor: `var(--${a.pillar})` }} /><stop offset=".9" style={{ stopColor: `var(--${b.pillar})` }} /></linearGradient></defs>
        <g fill="none" stroke={`url(#${id})`}>
          <path pathLength={1} d="M84 62 C84 34 116 22 142 32 S186 58 212 44 S262 36 262 62" />
          <path pathLength={1} d="M150 35 C158 16 178 14 178 25 C178 33 167 32 169 25" />
        </g>
        <path class="l" style={color(a.pillar)} transform="translate(87 48) rotate(-80) translate(-2 -32)" d={LEAF} />
        <path class="l" style={color(b.pillar)} transform="translate(259 48) rotate(-10) translate(-2 -32)" d={LEAF} />
      </svg>
      <div class="touching">{[a, b].map((c) => {
        const graft = S.nodes.get(c.id)?.graft;
        return (
          <div key={c.id} style={color(c.pillar)}>
            <h3>{c.title}</h3>
            <p class="small">{brief(c.core)}</p>
            {graft && <p class="small"><b>Your note:</b> {graft}</p>}
            <p class="small soft"><cite>{S.books.get(c.bookId)?.title}</cite></p>
          </div>
        );
      })}</div>
      <form ref={form} class="vform" onSubmit={save}>
        <label for={id + 'n'}>What connects them?</label>
        <input id={id + 'n'} type="text" maxLength={60} autoComplete="off" enterKeyHint="done" value={name} onInput={(e: any) => setName(e.target.value)} />
        <div class="row"><button class="btn main" disabled={!name.trim()}>Name the vine</button><button type="button" class="btn quiet" onClick={onClose}>Not now</button></div>
      </form>
    </Sheet>
  );
}

/** Vines attached to one leaf, for the leaf's sheet. */
export function VinesOf({ id }: { id: string }) {
  const uid = useId();
  const list = [...S.vines.values()].filter((v) => v.a === id || v.b === id).sort((x, y) => y.at - x.at);
  if (!list.length) return null;
  return (
    <ul class="vines" aria-label="Vines from this leaf">
      {list.map((v) => {
        const o = S.cards.get(v.a === id ? v.b : v.a), book = o && S.books.get(o.bookId);
        return (
          <li key={v.id} style={o && color(o.pillar)}>
            <div id={uid + v.id}>
              <b>{v.name}</b>
              {o && <p class="small soft">Joins <span>{o.title}</span>{book && <>, <cite>{book.title}</cite></>}</p>}
            </div>
            <button type="button" class="btn quiet slim" aria-describedby={uid + v.id} onClick={() => cutVine(v.id)}>Cut this vine</button>
          </li>
        );
      })}
    </ul>
  );
}
