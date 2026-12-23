import { useRef, useState } from 'react';
import type { Book } from '../types.ts';
import { S, bookCards, cancelJob, openBook, removeBook, setPrefs, upload, warmWorker, type Job } from '../store.ts';
import { cloud } from '../cloud.ts';
import { color } from './Idea.tsx';

const money = (n?: number) => (!n ? '' : n < 0.01 ? ' Claude cost less than $0.01.' : ` Claude cost about $${n.toFixed(2)}.`);
const secs = (ms: number) => (ms < 950 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 1000)} s`);

function JobRow({ j }: { j: Job }) {
  const b = j.bookId ? S.books.get(j.bookId) : undefined;
  const live = !j.ms && !j.error;
  return (
    <div class="job" aria-live="polite">
      <div class="row" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
        <b style={{ overflowWrap: 'anywhere' }}>{b?.title ?? j.name}</b>
        <button class="btn quiet slim" onClick={() => cancelJob(j.id)}>{live ? 'Stop' : 'Dismiss'}</button>
      </div>
      {live && <div class="meter"><i style={{ width: Math.max(3, j.done * 100) + '%' }} /></div>}
      <p class="soft small">
        {j.error ? j.error + money(j.cost) : (live ? (j.count ? `${j.count} ideas so far${j.label ? `. Reading “${j.label.slice(0, 60)}”` : ''}` : 'Opening the book…') : `${j.count} ideas in ${secs(j.ms!)}.${money(j.cost)} ${j.note ?? ''}`)}
      </p>
      {j.count > 0 && j.bookId && <button class="btn main slim" style={{ marginTop: 12 }} onClick={() => openBook(j.bookId!)}>{live ? 'Start reading now' : 'Read the first 8'}</button>}
    </div>
  );
}

export function BookRow({ b, manage }: { b: Book; manage?: boolean }) {
  const cards = bookCards(b.id), planted = cards.filter((c) => S.nodes.has(c.id)).length;
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const can = manage && cloud.on && cloud.user && b.status === 'ready' && !b.published && cards.some((c) => c.engine === 'local' || c.engine === 'claude');
  return (
    <li style={color(b.pillar)}>
      <span class="spine" />
      <div>
        <h3>{b.title}</h3>
        <p class="soft small">{b.author !== 'Unknown author' && `${b.author}. `}{b.status === 'processing' ? 'Reading… ' : b.status === 'failed' ? b.error + ' ' : ''}{cards.length} ideas{planted ? `, ${planted} planted` : ''}{b.published ? ', shared' : ''}</p>
        {sure && (
          <div class="row small" style={{ marginTop: 8 }}>
            <span>Remove this book{planted ? ` and its ${planted} planted ${planted > 1 ? 'leaves' : 'leaf'}` : ''}?</span>
            <button class="btn slim" onClick={() => removeBook(b.id)}>Remove</button>
            <button class="btn quiet slim" onClick={() => setSure(false)}>Keep</button>
          </div>
        )}
        {can && !sure && <button class="btn quiet slim" style={{ marginLeft: -10 }} disabled={busy} onClick={async () => { setBusy(true); await cloud.publish(b); setBusy(false); }}>{busy ? 'Sharing…' : 'Share its ideas'}</button>}
      </div>
      <div class="row">
        {cards.length > 0 && <button class="btn slim" onClick={() => openBook(b.id)}>Read</button>}
        {manage && !sure && <button class="btn quiet slim" aria-label={`Remove ${b.title}`} onClick={() => setSure(true)}>Remove</button>}
      </div>
    </li>
  );
}

export function Library() {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const mine = [...S.books.values()].filter((b) => b.source === 'upload' && !S.jobs.some((j) => j.bookId === b.id && !j.ms && !j.error)).sort((a, b) => b.addedAt - a.addedAt);
  const rest = [...S.books.values()].filter((b) => b.source !== 'upload' && bookCards(b.id).length);
  const claude = S.prefs.engine === 'claude' && S.prefs.key;
  return (
    <div class="page"><div class="wrap">
      <h1>Library</h1>
      <div class={'drop' + (over ? ' over' : '')}
        onDragOver={(e: any) => { e.preventDefault(); warmWorker(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e: any) => { e.preventDefault(); setOver(false); upload([...e.dataTransfer.files]); }}>
        <button class="btn main" onPointerEnter={warmWorker} onClick={() => { warmWorker(); input.current!.click(); }}>Add a book</button>
        <p class="soft small">EPUB, PDF or text. {claude ? 'Book text goes to Claude with your key.' : 'It is read on this device and never uploaded.'} <a href="#you">{claude ? 'Change' : 'Use Claude instead'}</a></p>
        <input ref={input} type="file" multiple hidden accept=".epub,.pdf,.txt,.md,application/epub+zip,application/pdf,text/plain" onChange={(e: any) => { upload([...e.target.files]); e.target.value = ''; }} />
      </div>
      {S.jobs.map((j) => <JobRow key={j.id} j={j} />)}
      {mine.length > 0 && <section><h2>Your books</h2><ul class="books">{mine.map((b) => <BookRow key={b.id} b={b} manage />)}</ul></section>}
      <section><h2>Starter shelf</h2><ul class="books">{rest.map((b) => <BookRow key={b.id} b={b} />)}</ul></section>
    </div></div>
  );
}
export { setPrefs };
