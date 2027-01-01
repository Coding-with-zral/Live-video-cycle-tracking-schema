import {test} from 'node:test';import assert from 'node:assert/strict';
import {canonicalPost,normalizeSnapshot,saveRecord,readStorage,toCsv,csvCell,decodeBackup} from './tracker.js';
import {readFile} from 'node:fs/promises';import {JSDOM} from 'jsdom';
const now=Date.parse('2027-01-01T15:30:00Z');
const input={platform:'youtube',url:'https://youtu.be/abcdefghijk?si=personal',title:'Example',captured:'2027-01-01T14:30:00Z',views:'120',likes:'4',comments:'',shares:'0'};
test('canonical post links for five platforms, remove tracking parameters',()=>{
 assert.equal(canonicalPost('youtube',input.url),'https://www.youtube.com/watch?v=abcdefghijk');
 assert.equal(canonicalPost('tiktok','https://www.tiktok.com/@example/video/12345678912345?x=1'),'https://www.tiktok.com/@example/video/12345678912345');
 assert.equal(canonicalPost('instagram','https://www.instagram.com/reel/abcD_123/?igsh=abc'),'https://www.instagram.com/reel/abcD_123/');
 assert.equal(canonicalPost('x','https://twitter.com/test/status/123456789?utm_source=foo'),'https://x.com/test/status/123456789');
 assert.equal(canonicalPost('facebook','https://www.facebook.com/watch/?v=123456&tracking=abc'),'https://www.facebook.com/watch/?v=123456');
 for(const bad of ['http://youtu.be/abcdefghijk','https://youtu.be.evil.example/abcdefghijk','https://x.com/test/status/12345678','https://user:secret@youtube.com/watch?v=abcdefghijk','javascript:alert(1)','https://youtube.com:444/watch?v=abcdefghijk'])assert.throws(()=>canonicalPost('youtube',bad));
});
test('metrics distinguish unknown from true zero and reject invalid values',()=>{
 const m=normalizeSnapshot(input,now);assert.equal(m.views,120);assert.equal(m.comments,null);assert.equal(m.shares,0);
 for(const val of ['-1','2.5','1e15','not a number'])assert.throws(()=>normalizeSnapshot({...input,views:val},now));
 assert.throws(()=>normalizeSnapshot({...input,captured:'2028-01-01T00:00:00Z'},now));
 assert.throws(()=>normalizeSnapshot({...input,views:'',likes:'',comments:'',shares:''},now));
});
test('a later snapshot extends existing post; no duplicate times or fabricated views',()=>{
 let r=saveRecord([],input,now);r=saveRecord(r,{...input,captured:'2027-01-01T15:20:00Z',views:'155'},now);
 assert.equal(r.length,1);assert.equal(r[0].snapshots.length,2);assert.equal(r[0].snapshots[1].views-r[0].snapshots[0].views,35);
 assert.throws(()=>saveRecord(r,input,now));
 assert.equal(decodeBackup(JSON.stringify({version:1,records:r}))[0].snapshots.length,2);
 assert.throws(()=>decodeBackup(JSON.stringify({version:1,records:[{platform:'youtube',url:'https://example.invalid',title:'invalid',snapshots:[r[0].snapshots[0]]}]})));
});
test('CSV carries manual provenance and guards spreadsheet formulas',()=>{const r=saveRecord([],{...input,title:'=1+1'},now);assert.match(toCsv(r),/"'=1\+1"/);assert.match(toCsv(r),/"manual"/);assert.equal(csvCell('hello,world'),'"hello,world"');});
test('real user form stores, reloads, displays and clears browser-only snapshots',async()=>{
 const html=await readFile(new URL('../dist-preview/tracker.html',import.meta.url),'utf8');
 const src=await readFile(new URL('../dist-preview/tracker.js',import.meta.url),'utf8');
 const dom=new JSDOM(html,{url:'https://cycletrack.test/tracker.html',runScripts:'outside-only'});
 const w=dom.window;w.structuredClone=structuredClone;w.confirm=()=>true;let calls=0;w.fetch=()=>{calls++;throw Error('Unexpected external fetch')};
 try{w.eval(src.replaceAll('export function ','function '));const d=w.document;d.getElementById('platform').value='youtube';d.getElementById('post-url').value=input.url;d.getElementById('post-title').value='<img src=x onerror=alert(1)>';d.getElementById('views').value='125';d.getElementById('likes').value='5';d.getElementById('record-form').dispatchEvent(new w.Event('submit',{cancelable:true,bubbles:true}));
 assert.equal(d.getElementById('post-count').textContent,'1');assert.equal(d.getElementById('view-count').textContent,'125');assert.equal(d.getElementById('records').querySelector('img'),null);
 assert.equal(readStorage(w.localStorage)[0].snapshots[0].views,125);assert.equal(calls,0);
 d.getElementById('clear').click();assert.equal(d.getElementById('post-count').textContent,'0');assert.deepEqual(readStorage(w.localStorage),[]);
 } finally{w.close();}
});
