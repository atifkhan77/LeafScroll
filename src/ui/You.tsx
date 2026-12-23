import { useState } from 'react';
import { S, setPrefs, toast } from '../store.ts';
import { wipe } from '../db.ts';
import { cloud } from '../cloud.ts';
import { BookRow } from './Library.tsx';
import { Backup } from './Backup.tsx';

const THEMES: [string, string, string, string][] = [
  ['linear-violet', 'Linear Violet', '#141418', '#8B5CF6'], ['electric-emerald', 'Electric Emerald', '#131A16', '#10B981'],
  ['warm-parchment', 'Warm Parchment', '#F7F3EB', '#C27830'], ['clean-editorial', 'Clean Editorial', '#F8FAFC', '#4F46E5'], ['warm-obsidian', 'Warm Obsidian', '#1E1B18', '#D99B4E'],
];

function Account() {
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState('');
  const [name, setName] = useState(cloud.username ?? '');
  if (!cloud.on) return null;
  if (cloud.user) return (
    <section><h2>Sync</h2>
      <p class="soft">Signed in as {cloud.user.email}. Leaves from the starter shelf and from shared books sync across your devices, with your notes and vines, which only you can see. Private books stay on this one.</p>
      <label for="un">Username for your public tree link</label>
      <div class="row" style={{ flexWrap: 'nowrap' }}><input id="un" type="text" value={name} maxLength={30} onInput={(e: any) => setName(e.target.value)} /><button class="btn" onClick={async () => setMsg(await cloud.setUsername(name))}>Save</button></div>
      {cloud.username && <p class="small" style={{ marginTop: 8 }}><a href={`#u=${cloud.username}`}>{location.host}/#u={cloud.username}</a></p>}
      {msg && <p class="small soft" role="status">{msg}</p>}
      <button class="btn quiet" style={{ marginLeft: -10 }} onClick={() => cloud.signOut()}>Sign out</button>
    </section>
  );
  return (
    <section><h2>Sync</h2>
      <p class="soft">Sign in to keep your tree on every device. We email you a link; there is no password.</p>
      <form onSubmit={async (e: any) => { e.preventDefault(); setMsg(await cloud.signIn(email)); }}>
        <label for="em">Email</label>
        <div class="row" style={{ flexWrap: 'nowrap' }}><input id="em" type="email" required autoComplete="email" value={email} onInput={(e: any) => setEmail(e.target.value)} /><button class="btn main">Send link</button></div>
      </form>
      {msg && <p class="small soft" role="status" style={{ marginTop: 8 }}>{msg}</p>}
    </section>
  );
}

export function You() {
  const p = S.prefs;
  const [key, setKey] = useState(p.key);
  const [sure, setSure] = useState(false);
  const ups = [...S.books.values()].filter((b) => b.source === 'upload').sort((a, b) => b.addedAt - a.addedAt);
  const rooted = [...S.nodes.values()].filter((n) => n.nextReviewAt == null).length;
  return (
    <div class="page"><div class="wrap">
      <h1>{p.name || 'You'}</h1>
      <p class="soft">{S.nodes.size} planted, {rooted} rooted.</p>
      {S.storageError && <p class="job">This browser is blocking storage, so nothing you do here will be saved. Private windows often cause this.</p>}
      <label for="nm">Name shown on trees you share</label>
      <input id="nm" type="text" maxLength={40} value={p.name} onChange={(e: any) => setPrefs({ name: e.target.value.trim() })} />

      <section><h2>Uploaded Content</h2>
        {ups.length ? <ul class="books">{ups.map((b) => <BookRow key={b.id} b={b} manage />)}</ul> : <p class="soft">Books you add appear here. <a href="#library">Add one</a></p>}
      </section>

      <section><h2>How books become ideas</h2>
        <div class="pick">
          <button aria-pressed={p.engine === 'local'} onClick={() => setPrefs({ engine: 'local' })}><span><b>On this device</b><br /><span class="soft small">Free, private and works offline. Picks the author’s own best sentences.</span></span></button>
          <button aria-pressed={p.engine === 'claude'} onClick={() => setPrefs({ engine: 'claude' })}><span><b>Claude</b><br /><span class="soft small">Writes each idea fresh, with a real scenario question. Needs an API key and costs money per book.</span></span></button>
        </div>
        {p.engine === 'claude' && (
          <>
            <label for="key">Claude API key</label>
            <div class="row" style={{ flexWrap: 'nowrap' }}><input id="key" type="password" autoComplete="off" spellcheck={false} placeholder="sk-ant-…" value={key} onInput={(e: any) => setKey(e.target.value)} /><button class="btn main" onClick={() => { setPrefs({ key: key.trim() }); toast(key.trim() ? 'Key saved on this device.' : 'Key removed.'); }}>Save</button></div>
            <p class="soft small" style={{ marginTop: 8 }}>The key is stored in this browser and sent only to Anthropic. Create one with a spending limit in the <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">Claude Console</a>.{!p.key && ' Until you save a key, books are read on this device.'}</p>
            <label for="model">Model</label>
            <select id="model" value={p.model} onChange={(e: any) => setPrefs({ model: e.target.value })}>
              <option value="claude-opus-5-6">Opus 5.6, best ideas</option>
              <option value="claude-sonnet-5-6">Sonnet 5.6, about half the price</option>
              <option value="claude-haiku-5-5">Haiku 5.5, cheapest</option>
            </select>
          </>
        )}
      </section>

      <section><h2>Theme</h2>
        <div class="pick two">{THEMES.map(([id, n, a, b]) => <button key={id} aria-pressed={p.theme === id} onClick={() => setPrefs({ theme: id })}><span class="sw" style={{ background: `linear-gradient(135deg, ${a} 50%, ${b} 50%)` }} />{n}</button>)}</div>
      </section>
      <Account />
      <section><h2>Your data</h2>
        <Backup />
        {sure ? <div class="row"><span>Erase every book, leaf and setting on this device? This cannot be undone.</span><button class="btn" onClick={async () => { await wipe(); localStorage.clear(); location.hash = ''; location.reload(); }}>Erase everything</button><button class="btn quiet" onClick={() => setSure(false)}>Keep</button></div>
          : <button class="btn" onClick={() => setSure(true)}>Erase this device</button>}
      </section>
    </div></div>
  );
}
