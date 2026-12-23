// Runs the real store and sync code several times in one process, each copy as a separate device with its own storage,
// against the real migrations in an in-memory Postgres. Only IndexedDB and the Supabase client are stand-ins.
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const G = globalThis as any;
G.document = { documentElement: { dataset: {} }, querySelector: () => null };
G.getComputedStyle = () => ({ getPropertyValue: () => '' });
G.location = { hash: '', origin: 'http://x', pathname: '/' };
G.window = G;
G.requestAnimationFrame ??= (f: () => void) => setTimeout(f);
G.__dev = {};

const DB = (d: string) => `const D = globalThis.__dev['${d}'].disk, K = { cards: 'id', books: 'id', nodes: 'cardId', takes: 'id', vines: 'id', kv: 'k' };
const copy = (x) => structuredClone(x), broken = () => { if (globalThis.__dev['${d}'].full) throw new Error('disk full'); };
export const loadAll = async () => ({ ...Object.fromEntries(Object.keys(K).map((s) => [s, [...D[s].values()].map(copy)])), kv: new Map([...D.kv.values()].map((x) => [x.k, copy(x.v)])) });
export const put = async (s, ...v) => { broken(); for (const x of v) D[s].set(x[K[s]], copy(x)); };
export const del = async (s, ...k) => { broken(); for (const x of k) D[s].delete(x); };
export const putAll = async (rows) => { broken(); for (const [s, xs] of Object.entries(rows)) for (const x of xs) D[s].set(x[K[s]], copy(x)); };
export const setKv = (k, v) => put('kv', { k, v });`;
registerHooks({
  resolve(spec, ctx, next) {
    const dev = ctx.parentURL?.match(/\?dev=.*$/)?.[0];
    if (spec === 'react') return next('preact/compat', ctx);
    if (dev && spec === '@supabase/supabase-js') return { url: `data:text/javascript,export const createClient = () => globalThis.__dev['${dev.match(/=(\w+)/)![1]}'].client`, shortCircuit: true };
    const r = next(spec, ctx);
    return dev && /^\.\.?\//.test(spec) ? { ...r, url: r.url + dev } : r;
  },
  load(url, ctx, next) {
    const d = url.match(/\?dev=(\w+)/)?.[1];
    if (!d) return next(url, ctx);
    if (/\/db\.ts\?/.test(url)) return { format: 'module', source: DB(d), shortCircuit: true };
    const r = next(url, ctx);
    return { ...r, source: String(r.source).replace(/import\.meta\.env\.VITE_\w+/g, `'on'`).replace(/\blocalStorage\b/g, `globalThis.__dev['${d}'].local`) };
  },
});

export const pg = new PGlite();
await pg.exec(`create schema auth; create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create role authenticated; create role anon; grant usage on schema auth, public to authenticated, anon;
  alter default privileges in schema public grant all on tables to authenticated, anon;`);
for (const f of ['migrations/0001_init.sql', 'migrations/0002_v2.sql', 'migrations/0003_uprooted.sql', 'migrations/0004_newest_removal.sql', 'seed.sql']) await pg.exec(readFileSync('supabase/' + f, 'utf8'));

type Net = { offline: boolean; refuse: string; uid: string };
/** The part of supabase-js that the app uses, turned into SQL and run as the signed-in reader. */
function client(net: Net, onAuth: (cb: any) => void) {
  const from = (table: string) => {
    let kind = 'select', cols = '*', rows: any[] = [], opts: any = {}, tail = '', single = false;
    const where: string[] = [], args: any[] = [], $ = (v: any) => `$${args.push(v)}`;
    const sql = () => {
      const w = where.length ? ` where ${where.join(' and ')}` : '';
      if (kind === 'select') {
        if (cols.includes('idea_cards(')) cols = `*, (select to_jsonb(c) || jsonb_build_object('books', (select to_jsonb(b) from books b where b.id = c.book_id)) from idea_cards c where c.id = card_id) idea_cards`;
        if (cols.includes('profiles(')) cols = '*, (select to_jsonb(p) from profiles p where p.id = user_id) profiles';
        return `select ${cols} from ${table}${w}${tail}`;
      }
      if (kind === 'delete') return `delete from ${table}${w}`;
      if (kind === 'update') { const set = Object.entries(rows[0]).map(([k, v]) => `${k} = ${$(v)}`).join(', '); return `update ${table} set ${set}${w}`; }
      const keys = Object.keys(rows[0]), key = opts.onConflict?.split(',');
      const conflict = !key ? '' : ` on conflict (${key}) do ${opts.ignoreDuplicates ? 'nothing' : `update set ${keys.map((k) => `${k} = excluded.${k}`)}`}`;
      return `insert into ${table} (${keys}) values ${rows.map((r) => `(${keys.map((k) => $(r[k]))})`)}${conflict}`;
    };
    const go = async () => {
      if (net.offline || net.refuse === table) return { data: null, error: new Error('Failed to fetch') };
      const q = sql();
      try {
        const r = await pg.transaction(async (tx) => { await tx.exec(`set local role authenticated; set local test.uid = '${net.uid}'`); return tx.query<any>(q, args); });
        const data = r.rows.map((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v])));
        return { data: single ? (data[0] ?? null) : data, error: null };
      } catch (error) { return { data: null, error }; }
    };
    const b: any = {
      select: (c: string) => ((cols = c), b), insert: (r: any) => ((kind = 'insert'), (rows = [r].flat()), b), upsert: (r: any, o: any) => ((kind = 'insert'), (rows = [r].flat()), (opts = o), b),
      update: (r: any) => ((kind = 'update'), (rows = [r]), b), delete: () => ((kind = 'delete'), b),
      eq: (k: string, v: any) => (where.push(`${k} = ${$(v)}`), b), in: (k: string, v: any[]) => (where.push(`${k}::text = any(${$(v)})`), b), match: (m: any) => { for (const [k, v] of Object.entries(m)) b.eq(k, v); return b; },
      order: (k: string, o?: any) => ((tail = ` order by ${k}${o?.ascending === false ? ' desc' : ''}${tail}`), b), range: (x: number, y: number) => ((tail += ` offset ${x} limit ${y - x + 1}`), b), limit: (n: number) => ((tail += ` limit ${n}`), b),
      maybeSingle: () => ((single = true), b), then: (ok: any, no: any) => go().then(ok, no),
    };
    return b;
  };
  return { from, auth: { onAuthStateChange: onAuth } };
}

export const disk = () => Object.fromEntries(['cards', 'books', 'nodes', 'takes', 'vines', 'kv'].map((s) => [s, new Map()]));
let copies = 0;
/** Starts the app. Pass an earlier device to start it again with the same storage. */
export async function device(uid: string | null, before?: any) {
  const id = 'd' + copies++, net: Net = { offline: false, refuse: '', uid: uid ?? '' }, box: Record<string, string> = before?.box ?? {};
  let auth: any, online = () => {};
  const me = (G.__dev[id] = { disk: before?.disk ?? disk(), full: false, client: client(net, (cb) => { auth = cb; }),
    local: { getItem: (k: string) => box[k] ?? null, setItem: (k: string, v: string) => { box[k] = v; }, removeItem: (k: string) => { delete box[k]; } } });
  G.addEventListener = (e: string, f: () => void) => { if (e === 'online') online = f; };
  const store = await import(`../../src/store.ts?dev=${id}`) as typeof import('../../src/store.ts');
  const { cloud } = await import(`../../src/cloud.ts?dev=${id}`) as typeof import('../../src/cloud.ts');
  const backup = await import(`../../src/backup.ts?dev=${id}`) as typeof import('../../src/backup.ts');
  await store.boot();
  await cloud.start();
  /** Waits until nothing has reached the database for a moment. */
  const idle = async () => { for (let i = 0; i < 6; i++) { await new Promise((r) => setTimeout(r, 15)); await pg.query('select 1'); } };
  const signIn = async (u: string | null) => { net.uid = u ?? ''; auth('x', u ? { user: { id: u } } : null); await idle(); };
  if (uid) await signIn(uid);
  return { ...store, cloud, backup, net, me, box, disk: me.disk as any, idle, signIn, sync: async () => { net.offline = false; online(); await idle(); } };
}
let people = 0;
export async function reader() {
  const id = `00000000-0000-4000-8000-${String(++people).padStart(12, '0')}`;
  await pg.query('insert into auth.users values ($1)', [id]);
  return id;
}
