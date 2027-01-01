const KEY='cycletrack-real-manual-v1', MAX_POSTS=200, MAX_SNAPSHOTS=100;
const PLATFORM={youtube:'YouTube',tiktok:'TikTok',instagram:'Instagram',x:'X',facebook:'Facebook'};
const METRICS=['views','likes','comments','shares'];
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
export function canonicalPost(platform,value){
  if(!Object.hasOwn(PLATFORM,platform))throw Error('Choose a supported platform.');
  let u;try{u=new URL(String(value).trim())}catch{throw Error('Enter a valid public post link.')}
  if(u.protocol!=='https:'||u.username||u.password||u.port)throw Error('Only standard HTTPS public post URLs are accepted.');
  let h=u.hostname.toLowerCase().replace(/^www\./,''),p=u.pathname.replace(/\/+$/,'');
  let id;
  if(platform==='youtube'&&(h==='youtube.com'||h==='m.youtube.com'||h==='youtu.be')){
    id=h==='youtu.be'?p.slice(1):(p==='/watch'?u.searchParams.get('v'):p.match(/^\/(?:shorts|live)\/([A-Za-z0-9_-]+)$/)?.[1]);
    if(id&&/^[A-Za-z0-9_-]{11}$/.test(id))return 'https://www.youtube.com/watch?v='+id;
  }
  if(platform==='tiktok'&&h==='tiktok.com'&&/^\/@[A-Za-z0-9_.-]+\/video\/\d{8,25}$/.test(p))return 'https://www.tiktok.com'+p;
  if(platform==='instagram'&&h==='instagram.com'&&/^\/(?:reel|p|tv)\/[A-Za-z0-9_-]{3,40}$/.test(p))return 'https://www.instagram.com'+p+'/';
  if(platform==='x'&&['x.com','twitter.com','mobile.twitter.com'].includes(h)&&/^\/[A-Za-z0-9_]{1,30}\/status\/\d{5,25}$/.test(p))return 'https://x.com'+p;
  if(platform==='facebook'&&['facebook.com','m.facebook.com'].includes(h)){
    if(/^\/reel\/\d{5,25}$/.test(p)||/^\/[A-Za-z0-9_.-]+\/(?:videos|posts)\/\d{5,25}$/.test(p))return 'https://www.facebook.com'+p;
    id=u.searchParams.get('v');if((p==='/watch'||p==='/video.php')&&id&&/^\d{5,25}$/.test(id))return 'https://www.facebook.com/watch/?v='+id;
  }
  throw Error('Use a complete public video/post link from the selected platform, not a profile, shortened redirect or private attachment.');
}
export function normalizeSnapshot(input,now=Date.now()){
  const raw=String(input.captured||'');const t=new Date(raw).getTime();
  if(!raw||!Number.isFinite(t)||t<0||t>now+60000)throw Error('Choose a valid observation time, not in the future.');
  const m={};for(const k of METRICS){const v=input[k];if(v===''||v===undefined||v===null){m[k]=null;continue}const n=Number(v);if(!Number.isSafeInteger(n)||n<0||n>1e12)throw Error('Metrics must be whole numbers from 0 to 1 trillion.');m[k]=n;}
  if(METRICS.every(k=>m[k]===null))throw Error('Enter at least one measured count.');
  return {captured:new Date(t).toISOString(),...m};
}
export function saveRecord(records,input,now=Date.now()){
  const platform=input.platform,url=canonicalPost(platform,input.url),title=String(input.title||'').trim();
  if(!title||title.length>100)throw Error('Enter a short label (1–100 characters).');
  const snapshot=normalizeSnapshot(input,now),out=structuredClone(records);
  let row=out.find(r=>r.platform===platform&&r.url===url);
  if(!row){if(out.length>=MAX_POSTS)throw Error('Workspace is full (200 posts). Export then remove some records.');row={platform,url,title,snapshots:[]};out.push(row);}
  if(row.snapshots.some(s=>s.captured===snapshot.captured))throw Error('This post already has an observation at that time. Choose another capture time.');
  if(row.snapshots.length>=MAX_SNAPSHOTS)throw Error('This post has 100 snapshots. Export then remove the post to start a new history.');
  row.title=title;row.snapshots.push(snapshot);row.snapshots.sort((a,b)=>a.captured.localeCompare(b.captured));return out;
}
export function csvCell(v){let s=String(v??'');if(/^[\s]*[=+\-@\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
export function toCsv(records){const rows=[['platform','post_url','label','observed_at_utc',...METRICS,'source']];for(const r of records)for(const s of r.snapshots)rows.push([r.platform,r.url,r.title,s.captured,...METRICS.map(k=>s[k]),'manual']);return rows.map(r=>r.map(csvCell).join(',')).join('\r\n');}
export function readStorage(storage){let value;try{value=storage.getItem(KEY);if(!value)return [];return decodeBackup(value);}catch{throw Error("Saved records cannot be read safely. Export browser data before clearing or resetting this workspace.");}}
export function decodeBackup(value){if(typeof value!=="string"||value.length>8_000_000)throw Error("Invalid or oversized backup.");const p=JSON.parse(value);if(p.version!==1||!Array.isArray(p.records)||p.records.length>MAX_POSTS)throw Error();let out=[];for(const r of p.records){if(!Array.isArray(r.snapshots)||r.snapshots.length>MAX_SNAPSHOTS)throw Error();for(const snapshot of r.snapshots)out=saveRecord(out,{...snapshot,platform:r.platform,url:r.url,title:r.title});}return out;}
export function initTracker(){
 let records=[],readable=true;
 const status=(m,bad=false)=>{$('status').textContent=m;$('status').dataset.error=String(bad);};
 const store=next=>{try{localStorage.setItem(KEY,JSON.stringify({version:1,records:next}));records=next;return true;}catch{status('Could not save to browser storage; no change was made.',true);return false;}};
 const dateNow=()=>{const d=new Date();d.setMinutes(d.getMinutes()-d.getTimezoneOffset());return d.toISOString().slice(0,16)};
 const render=()=>{
   const latest=records.map(r=>r.snapshots.at(-1));const sum=(keys)=>{const values=latest.flatMap(s=>keys.map(k=>s[k])).filter(n=>n!==null);return values.length?values.reduce((n,v)=>n+v,0).toLocaleString():"—";};
   $('post-count').textContent=records.length.toLocaleString();$('view-count').textContent=sum(['views']);$('eng-count').textContent=sum(['likes','comments','shares']);$('snapshot-count').textContent=records.reduce((n,r)=>n+r.snapshots.length,0).toLocaleString();
   const root=$('records');root.replaceChildren();if(!records.length)root.append(el('p','No tracked posts yet. Add your first published video link.','muted'));
   for(const r of [...records].sort((a,b)=>b.snapshots.at(-1).captured.localeCompare(a.snapshots.at(-1).captured))){
     const last=r.snapshots.at(-1),prev=r.snapshots.at(-2),card=el('article',undefined,'record'),head=el('div',undefined,'record-head'),label=el('div');label.append(el('span',PLATFORM[r.platform],'pill'),el('h3',r.title));head.append(label);
     const remove=el('button','Remove');remove.type='button';remove.addEventListener('click',()=>{if(readable&&confirm('Remove this post and its local metric history?')&&store(records.filter(x=>x.url!==r.url||x.platform!==r.platform)))render();});head.append(remove);
     const a=el('a','Open public post ↗');a.href=r.url;a.target='_blank';a.rel='noopener noreferrer';
     card.append(head,a,el('p','Manual snapshot · '+new Date(last.captured).toLocaleString(),'muted'));
     const grid=el('div',undefined,'metric-grid');for(const k of METRICS){const box=el('div');box.append(el('small',k[0].toUpperCase()+k.slice(1)),el('strong',last[k]===null?'—':last[k].toLocaleString()));if(prev&&last[k]!==null&&prev[k]!==null)box.append(el('small',(last[k]-prev[k]>=0?'+':'')+(last[k]-prev[k]).toLocaleString()+' since prior'));grid.append(box);}
     card.append(grid);
     const update=el('button','Record new snapshot');update.type='button';update.addEventListener('click',()=>{$('platform').value=r.platform;$('post-url').value=r.url;$('post-title').value=r.title;$('captured').value=dateNow();for(const k of METRICS)$(k).value='';$('captured').focus();});
     const history=el('details');history.append(el('summary',r.snapshots.length+' recorded observation(s)'));for(const s of [...r.snapshots].reverse())history.append(el('p',new Date(s.captured).toLocaleString()+' · '+METRICS.map(k=>k+': '+(s[k]??'—')).join(' · '),'muted'));
     card.append(update,history);root.append(card);
   }
   for(const id of ['export','backup','clear'])$(id).disabled=!records.length;
 };
 try{records=readStorage(localStorage)}catch(e){readable=false;status(e.message,true);$('record-form').querySelector('button[type="submit"]').disabled=true;}
 $('captured').value=dateNow();render();
 $('record-form').addEventListener('submit',e=>{e.preventDefault();if(!readable)return;try{const data={platform:$('platform').value,url:$('post-url').value,title:$('post-title').value,captured:$('captured').value};for(const k of METRICS)data[k]=$(k).value;const next=saveRecord(records,data);if(store(next)){status('Saved manual observation in this browser.');render();for(const k of METRICS)$(k).value='';}}catch(e){status(e.message,true)}});
 const download=(content,type,name)=>{const u=URL.createObjectURL(new Blob([content],{type}));const a=el('a');a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);};
 $('export').addEventListener('click',()=>download(toCsv(records),'text/csv;charset=utf-8','cycletrack-manual.csv'));
 $('backup').addEventListener('click',()=>download(JSON.stringify({version:1,records},null,2),'application/json','cycletrack-manual-backup.json'));
 $('restore').addEventListener('change',async e=>{const file=e.target.files?.[0];try{if(!file)return;if(file.size>8_000_000)throw Error('Backup exceeds 8 MB.');const next=decodeBackup(await file.text());if(!confirm('Replace this browser’s tracking records with '+next.length+' restored posts? Export your existing records first if needed.'))return;if(store(next)){readable=true;$('record-form').querySelector('button[type="submit"]').disabled=false;render();status('Backup restored in this browser.');}}catch{status('Invalid backup. No existing records were changed.',true);}finally{e.target.value='';}});
 $('clear').addEventListener('click',()=>{if(confirm('Clear all local records and snapshots? This cannot be undone without a backup.')&&store([])){render();status('Local records cleared.');}});
}
if(typeof document!=='undefined')initTracker();
