// Encodes column 6 (the leaf text) of a .tsv: node embed.mjs <model> <in.tsv> <out.bin> 6
// Run it from the work dir after `npm i @huggingface/transformers`; the app itself never needs that package.
import {pipeline,env} from '@huggingface/transformers';import {readFileSync as R,writeFileSync as W} from 'node:fs';env.cacheDir='./cache';
const [,,m,inp,out,col]=process.argv;const S=R(inp,'utf8').trimEnd().split('\n').map(l=>l.split('\t')[+col]);
const p=await pipeline('feature-extraction',m,{dtype:'q8',session_options:{intraOpNumThreads:2}});const A=new Float32Array(S.length*384);
const ord=S.map((_,i)=>i).sort((a,b)=>S[a].length-S[b].length);
for(let i=0;i<S.length;i+=32){const ix=ord.slice(i,i+32);const o=await p(ix.map(j=>S[j]),{pooling:m.includes('bge')?'cls':'mean',normalize:true});ix.forEach((j,k)=>A.set(o.data.subarray(k*384,k*384+384),j*384))}
W(out,Buffer.from(A.buffer));console.log(m,S.length);
