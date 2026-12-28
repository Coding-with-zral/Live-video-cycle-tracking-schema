import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {createServer} from 'node:http';
import {JSDOM,VirtualConsole} from 'jsdom';
import {webcrypto} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const dist=fileURLToPath(new URL('../dist-preview/',import.meta.url));
const html=await readFile(path.join(dist,'index.html'),'utf8'),app=await readFile(path.join(dist,'app.js'),'utf8');
const sleep=()=>new Promise(r=>setTimeout(r,25));
async function waitFor(fn){for(let i=0;i<100;i++){if(fn())return;await sleep()}throw Error('Expected UI state was not reached')}
test('production HTTP serves only the preview HTML, JS, styles and local fonts',async()=>{
 const server=createServer(async(req,res)=>{try{const file=req.url==='/'?'index.html':req.url.slice(1); if(file.includes('/')||!((await readdir(dist)).includes(file)))throw Error();const b=await readFile(path.join(dist,file));res.end(b)}catch{res.writeHead(404).end()}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{
  const base='http://127.0.0.1:'+server.address().port;
  for(const file of ['/',...(await readdir(dist)).filter(f=>f!=='index.html').map(f=>'/'+f)]){
   const r=await fetch(base+file);assert.equal(r.status,200);await r.arrayBuffer();
  }
  for(const file of ['/firebaseClient.js','/firebase-applet-config.json','/api/cycles','/src/server.js'])assert.equal((await fetch(base+file)).status,404);
  assert.match(html,/Noncommercial demo/);assert.doesNotMatch(html,/fonts\.googleapis\.com/);
  assert.doesNotMatch(app,/www\.gstatic\.com\/firebasejs|https:\/\/www\.youtube\.com/);
 }finally{await new Promise(r=>server.close(r))}
});
test('actual production browser script opens latest landing, dashboard, samples and schema validator without network',async()=>{
 const errors=[],virtualConsole=new VirtualConsole();
 virtualConsole.on('jsdomError',e=>errors.push(e.message));
 const dom=new JSDOM(html,{url:'https://cycletrack.example.invalid/',runScripts:'outside-only',virtualConsole});
 const w=dom.window;
 try {
  Object.defineProperty(w,'crypto',{value:webcrypto});w.TextEncoder=TextEncoder;w.structuredClone=structuredClone;
  let calls=0;w.fetch=()=>{calls++;throw Error('Unexpected network request')};w.XMLHttpRequest=function(){calls++;throw Error('Unexpected XMLHttpRequest')};
  w.eval(app);
  await waitFor(()=>!w.document.getElementById('auth-gate').hidden);
  w.document.getElementById('btn-google-signin').click();
  await waitFor(()=>!w.document.getElementById('app-shell').hidden&&w.document.getElementById('btn-seed-samples'));
  w.document.getElementById('btn-seed-samples').click();
  await waitFor(()=>!w.document.getElementById('btn-seed-samples')&&w.document.body.textContent.includes('Sample videos and cycles added'));
  w.document.querySelector('[data-view="cycles"]').click();
  await waitFor(()=>w.document.body.textContent.includes('Sample clip'));
  w.document.querySelector('[data-view="validator"]').click();
  await waitFor(()=>w.document.getElementById('btn-load-latest'));
  w.document.getElementById('btn-load-latest').click();
  w.document.getElementById('btn-validate-json').click();
  await waitFor(()=>/Valid cycle envelope/.test(w.document.body.textContent));
  assert.equal(calls,0);assert.deepEqual(errors,[]);
  assert.equal(w.document.getElementById('webhook-secret').disabled,true);
  w.document.getElementById('btn-signout').click();
  await waitFor(()=>!w.document.getElementById('auth-gate').hidden);
 } finally{w.close()}
});
test('configuration denies networking, camera and all streaming while preserving static assets',async()=>{
 const v=JSON.parse(await readFile(new URL('../vercel.json',import.meta.url),'utf8'));
 assert.equal(v.outputDirectory,'dist-preview');
 assert.match(v.headers[0].headers[0].value,/connect-src 'none'/);
 assert.match(v.headers[0].headers[0].value,/media-src 'none'/);
 assert.match(v.headers[0].headers.at(-1).value,/camera=\(\)/);
});
