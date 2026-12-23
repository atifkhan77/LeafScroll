import { createHash } from 'node:crypto';
import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';

/** Adds a strict CSP to the built page and emits a service worker that precaches the shell. */
function pwa(): Plugin {
  return {
    name: 'leafscroll-pwa',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`).join(' ');
        const csp = `default-src 'self'; script-src 'self' ${inline}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://api.anthropic.com https://*.supabase.co wss://*.supabase.co; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'`;
        return html.replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${csp}">`);
      },
    },
    generateBundle(_o, bundle) {
      const files = Object.values(bundle);
      // Shell and EPUB reader are cached up front. PDF, Claude and Supabase code is cached on first use.
      const core = files.filter((f) => !/pdf|claude|supabase|\.map$/i.test(f.fileName) && !(f.type === 'chunk' && f.moduleIds.some((m) => /pdfjs-dist|@supabase|@anthropic-ai/.test(m)))).map((f) => '/' + f.fileName).filter((f) => f !== '/index.html');
      const list = JSON.stringify(['/', '/manifest.webmanifest', '/icon.svg', '/fonts/newsreader.woff2', ...core]);
      const rev = createHash('sha256').update(files.map((f) => f.fileName).sort().join()).digest('hex').slice(0, 10);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: `const C='leafscroll-${rev}',L=${list};
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(L)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const r=e.request,u=new URL(r.url);if(r.method!=='GET'||u.origin!==location.origin)return;
if(r.mode==='navigate'){e.respondWith(caches.match('/',{ignoreVary:true}).then(h=>{const n=fetch(r).then(s=>{if(s.ok){const k=s.clone();caches.open(C).then(c=>c.put('/',k))}return s});n.catch(()=>{});return h||n}));return}
e.respondWith(caches.match(r,{ignoreVary:true}).then(h=>h||fetch(r).then(s=>{if(s.ok&&u.pathname.startsWith('/assets/')){const k=s.clone();caches.open(C).then(c=>c.put(r,k))}return s})))});
` });
    },
  };
}

export default defineConfig({
  plugins: [preact(), pwa()],
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 2000 },
  worker: { format: 'es' },
});
