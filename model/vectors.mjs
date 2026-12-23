// GloVe 50d (gensim-data release glove-wiki-gigaword-50, at <work dir>/vec/glove.gz) reduced to 32 dimensions: node model/vectors.mjs <work dir>
import {createReadStream,writeFileSync as W} from 'node:fs';import {createGunzip} from 'node:zlib';import {createInterface} from 'node:readline';
const d=process.argv[2],ws=[],V=[];let n=0;const inp=createReadStream(d+'/vec/glove.gz').pipe(createGunzip());
for await(const l of createInterface({input:inp})){if(!n++)continue;if(n>60000){inp.destroy();break}const p=l.split(' ');if(!/^[a-z][a-z'-]*$/.test(p[0]))continue;ws.push(p[0]);V.push(p.slice(1).map(Number))}
const m=Array(50).fill(0);for(const v of V)v.forEach((x,i)=>m[i]+=x/V.length);for(const v of V)for(let i=0;i<50;i++)v[i]-=m[i];
const C=Array.from({length:50},()=>Array(50).fill(0));for(const v of V)for(let i=0;i<50;i++)for(let j=0;j<50;j++)C[i][j]+=v[i]*v[j]/V.length;
const pcs=[];for(let k=0;k<32;k++){let u=Array.from({length:50},(_,i)=>Math.sin(i*3.1+k));let e=0;for(let t=0;t<300;t++){const q=C.map(r=>r.reduce((a,x,i)=>a+x*u[i],0));e=Math.hypot(...q);u=q.map(x=>x/e)}pcs.push(u);for(let i=0;i<50;i++)for(let j=0;j<50;j++)C[i][j]-=e*u[i]*u[j]}
W(d+'/vec/words.json',JSON.stringify(ws));W(d+'/vec/pca32.bin',Buffer.from(Float32Array.from(V.flatMap(v=>pcs.map(u=>u.reduce((a,x,i)=>a+x*v[i],0)))).buffer));console.log(ws.length);
