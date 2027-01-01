// Isolated, read-only Google API adapter. No browser credentials or OAuth required for public videos.
const idSyntax=/^[A-Za-z0-9_-]{11}$/;
export function parseYouTubeId(value){
  if(typeof value!=='string'||value.length>1000) return null;
  if(idSyntax.test(value)) return value;
  let u;try{u=new URL(value);}catch{return null;}
  if(u.protocol!=='https:'||u.port||u.username||u.password) return null;
  let id;
  if(u.hostname==='youtu.be') id=u.pathname.match(/^\/([A-Za-z0-9_-]{11})\/?$/)?.[1];
  else if(['www.youtube.com','youtube.com','m.youtube.com'].includes(u.hostname)){
    if(u.pathname==='/watch'&&u.searchParams.getAll('v').length===1) id=u.searchParams.get('v');
    else id=u.pathname.match(/^\/(?:shorts|live)\/([A-Za-z0-9_-]{11})\/?$/)?.[1];
  }
  return idSyntax.test(id??'')?id:null;
}
const count=x=>typeof x==='string'&&/^\d{1,20}$/.test(x)?x:null;
export async function fetchPublicYouTube(value,{key,store,request=fetch,clock=Date.now,limit=100}={}){
  if(typeof key!=='string'||!key.trim()||!store) return {status:'not_configured'};
  const id=parseYouTubeId(value); if(!id) return {status:'invalid_video'};
  if(!store.reservePublicRead(limit)) return {status:'quota_exhausted'};
  const url=new URL('https://youtube.googleapis.com/youtube/v3/videos');
  url.searchParams.set('id',id);url.searchParams.set('part','statistics,status');
  url.searchParams.set('fields','items(id,statistics(viewCount,likeCount,commentCount),status(privacyStatus))');
  try {
    const res=await request(url,{headers:{'X-Goog-Api-Key':key,accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(8000)});
    if(res.status===429||res.status===403) return {status:'provider_limit_or_denial'};
    if(!res.ok) return {status:'provider_error'};
    const body=await res.json(); const item=body?.items?.find?.(r=>r.id===id);
    if(!item||item.status?.privacyStatus!=='public') return {status:'unavailable'};
    const s=item.statistics??{};
    // This snapshot is display-only, never inserted into manual history/exports, no ratios.
    return {status:'ok',source:'YouTube Data API',videoId:id,fetchedAt:new Date(clock()).toISOString(),expiresAt:new Date(clock()+300000).toISOString(),views:count(s.viewCount),likes:count(s.likeCount),comments:count(s.commentCount)};
  } catch {return {status:'provider_error'};}
}
