// Minimal IndexedDB layer: six stores, batched writes, no dependency.
import type { Book, Card, Take, TreeNode, Vine } from './types.ts';
type Stores = { cards: Card; books: Book; nodes: TreeNode; takes: Take; vines: Vine; kv: { k: string; v: unknown } };
const KEYS: Record<keyof Stores, string> = { cards: 'id', books: 'id', nodes: 'cardId', takes: 'id', vines: 'id', kv: 'k' };

let opening: Promise<IDBDatabase> | null = null;
const open = () => (opening ??= new Promise((ok, no) => {
  const r = indexedDB.open('leafscroll', 2);
  r.onupgradeneeded = () => {
    // Additive: a v1 reader keeps every book and leaf.
    const have = r.result.objectStoreNames;
    for (const [s, keyPath] of Object.entries(KEYS)) if (!have.contains(s)) {
      const st = r.result.createObjectStore(s, { keyPath });
      if (s === 'cards') st.createIndex('bookId', 'bookId');
    }
  };
  r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result); };
  r.onerror = () => no(r.error);
}));

export async function loadAll() {
  const db = await open();
  const tx = db.transaction(Object.keys(KEYS), 'readonly');
  const all = <K extends keyof Stores>(s: K) => new Promise<Stores[K][]>((ok, no) => {
    const r = tx.objectStore(s).getAll();
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  const [cards, books, nodes, takes, vines, kv] = await Promise.all([all('cards'), all('books'), all('nodes'), all('takes'), all('vines'), all('kv')]);
  return { cards, books, nodes, takes, vines, kv: new Map(kv.map((x) => [x.k, x.v])) };
}
const run = async (stores: (keyof Stores)[], f: (tx: IDBTransaction) => void) => {
  const db = await open();
  return new Promise<void>((ok, no) => {
    const tx = db.transaction(stores, 'readwrite', { durability: 'relaxed' });
    f(tx);
    tx.oncomplete = () => ok();
    tx.onerror = tx.onabort = () => no(tx.error);
  });
};
export const put = <K extends keyof Stores>(s: K, ...v: Stores[K][]) => run([s], (tx) => v.forEach((x) => tx.objectStore(s).put(x)));
export const del = (s: keyof Stores, ...k: string[]) => run([s], (tx) => k.forEach((x) => tx.objectStore(s).delete(x)));
/** Several stores at once: all of it is written, or none. */
export const putAll = (rows: { [K in keyof Stores]?: Stores[K][] }) => run(Object.keys(rows) as (keyof Stores)[], (tx) => { for (const [s, xs] of Object.entries(rows)) for (const x of xs) tx.objectStore(s).put(x); });
export const setKv = (k: string, v: unknown) => put('kv', { k, v });
export const wipe = () => run(Object.keys(KEYS) as (keyof Stores)[], (tx) => { for (const s of Object.keys(KEYS)) tx.objectStore(s).clear(); });
