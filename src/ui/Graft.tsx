import { useId, useLayoutEffect, useRef, useState } from 'react';
import { S, setGraft } from '../store.ts';

const MAX = 140;
const NEAR = 30;
// Touch readers did not ask for a keyboard, so only a mouse or trackpad gets the caret unasked.
const fine = () => matchMedia('(hover: hover) and (pointer: fine)').matches;

/** Note field for a planted leaf. `fresh` = shown right after planting. */
export function Graft({ id, fresh, onDone }: { id: string; fresh?: boolean; onDone?: () => void }) {
  const note = S.nodes.get(id)?.graft ?? '';
  const [open, setOpen] = useState(!!fresh && !note);
  const [text, setText] = useState('');
  const field = useId();
  const form = useRef<HTMLFormElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const asked = useRef(false); // the reader opened the field themselves
  const back = useRef(false); // focus was in the field when it closed

  useLayoutEffect(() => {
    if (open) {
      const a = area.current!;
      // Otherwise the focus is still moved here, for screen readers, since the plant button has gone.
      (asked.current || fine() ? a : form.current!).focus({ preventScroll: true });
      a.setSelectionRange(a.value.length, a.value.length);
      form.current!.scrollIntoView({ block: 'nearest' });
    } else if (back.current) button.current?.focus({ preventScroll: true });
  }, [open]);

  const show = () => { asked.current = true; setText(note); setOpen(true); };
  const close = () => { back.current = !!form.current?.contains(document.activeElement); setOpen(false); onDone?.(); };
  const save = () => { if (!text.trim() && !note) return; setGraft(id, text); close(); };
  const key = (e: any) => {
    if (e.isComposing) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } // preventDefault keeps an enclosing dialog open
    else if (/^Arrow(Up|Down)$/.test(e.key) && !text && !asked.current) {
      // Nothing written: the arrows still turn the feed, which ignores keys that come from a field.
      e.preventDefault(); e.stopPropagation(); close();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: e.key, bubbles: true }));
    }
    else if (e.key === 'Enter' && e.target === area.current) { e.preventDefault(); save(); }
  };

  if (!open) return note
    ? <div class="reveal graft"><p><b>Your note:</b> {note}</p><button ref={button} class="btn quiet" onClick={show}>Edit note</button></div>
    : <div class="graft"><button ref={button} class="btn quiet" onClick={show}>Add a note</button></div>;

  const left = MAX - text.length;
  return (
    <form ref={form} class="reveal graft" tabIndex={-1} aria-label="Note" onSubmit={(e: any) => { e.preventDefault(); save(); }} onKeyDown={key}>
      <label for={field}>How does this apply to you?</label>
      <textarea id={field} ref={area} rows={2} maxLength={MAX} enterkeyhint="done" value={text} onInput={(e: any) => setText(e.target.value)} />
      <div class="row">
        <button class="btn main" disabled={!text.trim() && !note}>Save note</button>
        <button type="button" class="btn quiet" onClick={close}>{note ? 'Cancel' : 'Skip'}</button>
        {left <= NEAR && <span class="left soft small" aria-hidden="true">{left} left</span>}
      </div>
      {/* Spoken at two thresholds only, not on every key. */}
      <span class="sr" role="status">{left <= 0 ? 'No characters left' : left <= NEAR ? `Fewer than ${NEAR + 1} characters left` : ''}</span>
    </form>
  );
}
