import { useRef, useState } from 'react';
import { S, today } from '../store.ts';
import { makeBackup, parseBackup, restore, type Restored } from '../backup.ts';

const WORDS: [keyof Restored, string, string][] = [['books', 'book', 'books'], ['cards', 'idea', 'ideas'], ['leaves', 'leaf', 'leaves'], ['notes', 'note', 'notes'], ['vines', 'vine', 'vines'], ['takes', 'counter-take', 'counter-takes']];
function summary(r: Restored) {
  const parts = WORDS.flatMap(([k, one, many]) => (r[k] ? [`${r[k]} ${r[k] === 1 ? one : many}`] : []));
  return parts.length ? `Restored ${parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts.at(-1) : parts[0]}.` : 'Everything in this backup is already here.';
}

export function Backup() {
  const input = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState('');
  const save = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(makeBackup())], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `leafscroll-backup-${today()}.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    setMsg('Your backup is in this device’s downloads. Keep a copy somewhere else too.');
  };
  const open = async (file?: File) => {
    if (!file) return;
    setMsg('Restoring…');
    try {
      const data = parseBackup(await file.text());
      setMsg(summary(await restore(data).catch(() => { throw new Error('The backup could not be saved on this device. It may be out of space. Nothing was changed.'); })));
    } catch (e) { setMsg((e as Error).message); }
  };
  return (
    <div class="backup">
      <p class="soft">Your books and leaves live in this browser. Clearing its data removes them, so save a backup now and then. The file holds your ideas, leaves, notes, vines and counter-takes. It includes your private notes, but not your Claude API key or the book files.</p>
      <div class="row"><button class="btn main" onClick={save} disabled={!S.ready}>Save a backup</button><button class="btn" onClick={() => input.current!.click()}>Restore a backup</button></div>
      <input ref={input} type="file" hidden accept=".json,application/json" aria-label="Backup file" onChange={(e: any) => { open(e.target.files[0]); e.target.value = ''; }} />
      {msg && <p role="status" style={{ marginBottom: 16 }}>{msg}</p>}
    </div>
  );
}
