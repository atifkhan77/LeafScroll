import { createRoot } from 'react-dom/client';
import { Suspense, lazy, useEffect, useState } from 'react';
import './styles.css';
import './styles/graft.css';
import './styles/vine.css';
import './styles/tree.css';
import './styles/ask.css';
import './styles/list.css';
import { S, boot, closeVine, ensureDeck, releaseVine, today, useStore } from './store.ts';
import { cloud } from './cloud.ts';
import { Feed } from './ui/Feed.tsx';
import { Compare, Tree } from './ui/Tree.tsx';
import { Leaves } from './ui/Leaves.tsx';
import { Library } from './ui/Library.tsx';
import { VineSheet } from './ui/Vine.tsx';
import { You } from './ui/You.tsx';
import { CardSheet, TakesSheet } from './ui/Sheets.tsx';

// The matcher and its vocabulary load on first use; the service worker has already cached them for offline.
const AskSheet = lazy(() => import('./ui/Ask.tsx').then((m) => ({ default: m.AskSheet })));
const I = (d: string) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const TABS = [
  ['today', 'Today', I('M5 21C5 10 11 4 20 4c0 9-6 14-13 14M5 21c1-5 4-8 8-10')],
  ['tree', 'Tree', I('M3 12h5M8 12c4 0 3-7 8-7h4M8 12h12M8 12c4 0 3 7 8 7h4')],
  ['library', 'Library', I('M5 4v16M9 4v16M13 4.5l5 15M5 4h4M5 20h4')],
  ['you', 'You', I('M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21c0-4 3.6-6 8-6s8 2 8 6')],
] as const;

function Splash() {
  const B = ['M110 200 C110 150 110 130 110 96', 'M110 150 C112 122 140 120 158 104', 'M110 132 C108 104 82 102 64 88', 'M110 100 C110 80 126 66 132 50'];
  const L = [[158, 104, 'tech', 0], [64, 88, 'sci', -90], [132, 50, 'hist', 0], [110, 96, 'econ', -60]] as const;
  return (
    <div class="splash" aria-hidden="true"><svg viewBox="0 0 220 220">
      {B.map((d, i) => <path key={d} class="s" pathLength={1} d={d} style={{ animationDelay: i * 0.12 + 's' }} />)}
      {L.map(([x, y, c, r], i) => <g key={c} transform={`translate(${x} ${y}) rotate(${r}) translate(-2 -32)`}><path class="l" d="M2 32 C2 12 14 3 32 2 C32 20 22 32 2 32 Z" style={{ '--c': `var(--${c})`, animationDelay: 0.5 + i * 0.1 + 's' } as any} /></g>)}
    </svg></div>
  );
}

function App({ first }: { first: boolean }) {
  useStore();
  const [hash, setHash] = useState(location.hash.slice(1));
  const [card, setCard] = useState<string | null>(null);
  const [ask, setAsk] = useState(false);
  const [takes, setTakes] = useState<string | null>(null);
  useEffect(() => {
    const h = () => { setHash(location.hash.slice(1)); setCard(null); setTakes(null); setAsk(false); };
    addEventListener('hashchange', h);
    setHash(location.hash.slice(1)); // a tab tapped between the first paint and this line
    return () => removeEventListener('hashchange', h);
  }, []);
  const [route, arg = ''] = hash.split(/=(.*)/s);
  const tab = route === 'compare' || route === 'u' || route === 'list' ? 'tree' : TABS.some(([t]) => t === route) ? route : 'today';
  return (
    <div class="shell">
      <main>
        {route === 'compare' ? <Compare code={arg} onTap={setCard} /> : route === 'u' ? <Compare code={arg} load={() => cloud.tree(decodeURIComponent(arg))} onTap={setCard} />
          : route === 'list' ? <Leaves onTap={setCard} /> : tab === 'tree' ? <Tree onTap={setCard} onAsk={() => setAsk(true)} /> : tab === 'library' ? <Library /> : tab === 'you' ? <You /> : <Feed onTakes={setTakes} />}
      </main>
      <nav aria-label="Main">{TABS.map(([t, n, icon]) => <a key={t} href={'#' + t} aria-current={t === tab ? 'page' : undefined}>{icon}{n}</a>)}</nav>
      {ask && <Suspense fallback={null}><AskSheet onClose={() => setAsk(false)} onOpen={setCard} /></Suspense>}
      {card && <CardSheet key={card} id={card} onClose={() => { setCard(null); releaseVine(); }} onTakes={() => setTakes(card)} />}
      {takes && <TakesSheet id={takes} onClose={() => setTakes(null)} />}
      {S.vineOpen && S.vineOffer && <VineSheet pair={S.vineOffer} onClose={closeVine} />}
      {S.toast && <div class="toast" role="status">{S.toast}{S.toastAct && <button onClick={S.toastAct.run}>{S.toastAct.label}</button>}</div>}
      {first && <Splash />}
    </div>
  );
}

boot().then(() => {
  let first = false;
  try { first = !localStorage.getItem('met'); localStorage.setItem('met', '1'); } catch { /* private mode */ }
  createRoot(document.getElementById('app')!).render(<App first={first} />);
  cloud.start().catch(() => {});
  // A tab left open overnight gets the new day's deck when it comes back.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.deck?.day !== today()) { ensureDeck(); location.reload(); } });
  if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js');
});
