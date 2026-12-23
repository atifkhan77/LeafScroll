import { useEffect, useRef, useState } from 'react';
import { S } from '../store.ts';
import { MAX_BYTES, makeBackup, parseBackup, restore, type Restored } from '../backup.ts';

const count = (n: number, one: string, many = one + 's') => (n ? [`${n} ${n === 1 ? one : many}`] : []);
const join = (xs: string[]) => (xs.length > 1 ? xs.slice(0, -1).join(', ') + ' and ' + xs.at(-1) : xs[0]);
const left = (n: number) => (n ? ` ${n} damaged ${n === 1 ? 'record was' : 'records were'} left out.` : '');
function summary(r: Restored) {
  const parts = [...count(r.books, 'book'), ...count(r.cards, 'idea'), ...count(r.leaves, 'leaf', 'leaves'), ...count(r.notes, 'note'), ...count(r.vines, 'vine'), ...count(r.takes, 'counter-take')];
  return (parts.length ? `Restored ${join(parts)}.` : 'Everything in this backup is already here.') + left(r.skipped);
}
type File_ = ReturnType<typeof parseBackup>;
function holds(f: File_) {
  const parts = [...count(f.leaves.length, 'leaf', 'leaves'), ...count(f.books.length, 'book'), ...count(f.cards.length, 'idea'), ...count(f.leaves.filter((n) => n.graft).length, 'note'), ...count(f.vines.length, 'vine'), ...count(f.takes.length, 'counter-take')];
  const day = new Date(f.savedAt), when = Number.isNaN(+day) ? '' : ` from ${day.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`;
  return `This backup${when} holds ${parts.length ? join(parts) : 'no leaves or books'}.${left(f.skipped)}`;
}

export function Backup() {
  const input = useRef<HTMLInputElement>(null), yes = useRef<HTMLButtonElement>(null), pick = useRef<HTMLButtonElement>(null);
  const [msg, setMsg] = useState('');
  const [file, setFile] = useState<File_ | null>(null);
  useEffect(() => { if (file) yes.current!.focus(); }, [file]);
  const save = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(makeBackup())], { type: 'application/json' })), d = new Date(), two = (n: number) => String(n).padStart(2, '0');
    const a = Object.assign(document.createElement('a'), { href: url, download: `leafscroll-backup-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    setMsg('Your backup is in this device’s downloads. Keep a copy somewhere else too.');
  };
  const open = async (f?: File) => {
    if (!f) return;
    setFile(null); setMsg('');
    try {
      if (f.size > MAX_BYTES) throw new Error('This file is too large to be a LeafScroll backup.');
      setFile(parseBackup(await f.text()));
    } catch (e) { setMsg((e as Error).message); }
  };
  const close = (m: string) => { setFile(null); setMsg(m); pick.current?.focus(); };
  const add = async () => {
    try { close(summary(await restore(file!))); }
    catch { close('The backup could not be saved on this device. It may be out of space. Nothing was changed.'); }
  };
  return (
    <div class="backup">
      <p class="soft">Your books and leaves live in this browser. Clearing its data removes them, so save a backup now and then. The file holds your ideas, leaves, notes, vines, counter-takes and settings, but not your Claude API key or the book files.</p>
      <p class="soft">A backup includes your private notes and is not encrypted. Keep it somewhere private.</p>
      <div class="row"><button class="btn main" onClick={save} disabled={!S.ready}>Save a backup</button><button ref={pick} class="btn" onClick={() => input.current!.click()}>Restore a backup</button></div>
      <input ref={input} type="file" hidden accept=".json,application/json" aria-label="Backup file" onChange={(e: any) => { open(e.target.files[0]); e.target.value = ''; }} />
      {file && (
        <div role="group" aria-labelledby="bk">
          <p id="bk">{holds(file)} Restoring adds what is missing here and removes nothing.</p>
          <div class="row"><button ref={yes} class="btn main" onClick={add}>Restore</button><button class="btn quiet" onClick={() => close('')}>Cancel</button></div>
        </div>
      )}
      <p role="status" class="said">{msg}</p>
    </div>
  );
}
