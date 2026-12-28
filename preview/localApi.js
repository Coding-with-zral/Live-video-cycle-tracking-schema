import { validateCycle } from '../src/schema/cycle.js';
import { computeInsights, computeRecommendations, evaluateAlertThresholds, normalizeRules } from '../src/engine/optimizer.js';

export const profiles = {
  youtube:{aspect:'16:9',maxDuration:3600,label:'standard'},
  tiktok:{aspect:'9:16',maxDuration:60,label:'vertical-short'},
  instagram:{aspect:'4:5',maxDuration:90,label:'portrait'},
  x:{aspect:'16:9',maxDuration:140,label:'landscape-short'},
  facebook:{aspect:'1:1',maxDuration:240,label:'square'},
};
export const platformDetails = Object.entries(profiles).map(([name,p],i)=>({name,...p,variantId:name+'-v'+(i+1)+'-'+p.label.split('-')[0],configured:false,mode:'simulated',envVars:[]}));
export const failModes=['none','http_503','rate_limit','timeout','metrics_unavailable'];
const samplePath='https://example.invalid/sample.mp4';
const sha256 = async value => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),x=>x.toString(16).padStart(2,'0')).join('');
const numeric=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
export async function bulkValidate(items){
 if(!Array.isArray(items)||items.length<1||items.length>50)throw Error('Provide 1–50 fictional metadata rows.');
 const valid=[],invalid=[];
 for(let index=0;index<items.length;index++){
  const raw=items[index]||{},title=String(raw.title||'').trim(),duration=Number(raw.duration??30),width=Number(raw.width??1080),height=Number(raw.height??1920),fps=Number(raw.fps??30);
  if(!title||title.length>200||!numeric(duration,0,86400)||!numeric(width,1,16384)||!numeric(height,1,16384)||!numeric(fps,1,240)){
   invalid.push({index,reason:'A sample title and valid duration, dimensions and fps are required.'});continue;
  }
  // Only fictional identifiers retained; input file URLs and descriptive personal info never stored.
  const video={title:'Sample clip '+(index+1),description:'Synthetic metadata only',tags:['sample'],file_path:samplePath,duration,width:Math.round(width),height:Math.round(height),fps:Math.round(fps),audio_spec:'aac 48k'};
  video.video_fingerprint=await sha256(JSON.stringify(video));
  valid.push({index,video,fittingPlatforms:Object.keys(profiles).filter(key=>duration<=profiles[key].maxDuration)});
 }
 return {valid,invalid};
}
function rulesPreview(platforms,rules){
 const normalized=normalizeRules(rules);
 return {rules:normalized,optimization_insights:computeInsights(platforms,normalized),next_cycle_recommendations:computeRecommendations(platforms,{configured:()=>false,rules:normalized}),alerts:evaluateAlertThresholds(platforms,normalized)};
}
export async function runSampleCycle(video,platforms,rules,faultModes){
 if(!video||!numeric(Number(video.duration),0,86400))throw Error('Invalid sample video');
 const selected=Array.isArray(platforms)?platforms.filter(p=>Object.hasOwn(profiles,p)):Object.keys(profiles);
 if(!selected.length)throw Error('Select at least one supported platform.');
 const entries={},errors=[];
 const cycle_id=crypto.randomUUID(),fingerprint=await sha256(JSON.stringify({duration:Number(video.duration),width:Number(video.width),height:Number(video.height),fps:Number(video.fps)}));
 for(const name of new Set(selected)){
  const profile=platformDetails.find(p=>p.name===name),mode=failModes.includes(faultModes?.[name])?faultModes[name]:'none';
  const failed=mode!=='none'||Number(video.duration)>profile.maxDuration;
  const m=failed?{}:{views:1800+Object.keys(profiles).indexOf(name)*1200,likes:135,shares:22,comments:11,watchTime:6800,avgViewDuration:14,retentionRate:0.52,ctr:0.08};
  entries[name]={status:failed?'failed':'published',url:'https://example.invalid/simulated/'+name+'/'+cycle_id,variant_id:profile.variantId,metrics_1h:{...m,_simulated:true}};
  if(failed)errors.push({platform:name,message:'Sample failure: '+(mode==='none'?'duration exceeds platform limit':mode),code:'SIMULATED',retryable:true});
 }
 const result=rulesPreview(entries,rules),cycle={cycle_id,video_fingerprint:fingerprint,timestamp_utc:new Date().toISOString(),platforms:entries,errors,optimization_insights:result.optimization_insights,next_cycle_recommendations:result.next_cycle_recommendations};
 validateCycle(cycle);
 const metrics=Object.values(entries).map(e=>e.metrics_1h),healthy=metrics.filter(m=>m.views),total_views=healthy.reduce((x,m)=>x+m.views,0),avg_retention=healthy.length?0.52:0;
 return {cycle,stats:{total_views,avg_retention,engagement_rate:total_views?Number(((135+3*11+5*22)*healthy.length/total_views*100).toFixed(2)):0,has_errors:errors.length>0},alerts:result.alerts};
}
export async function api(path,options={}){
 const input=options.body?JSON.parse(options.body):{};
 switch(path){
  case '/api/cycles/platforms/details':return {data:platformDetails};
  case '/api/videos/bulk-validate':return {data:await bulkValidate(input.videos)};
  case '/api/cycles/run-stateless':return {data:await runSampleCycle(input.video,input.platforms,input.rules,input.faultModes)};
  case '/api/cycles/preview-rules':return {data:rulesPreview(input.platforms,input.rules)};
  case '/api/cycles/validate':try{return {data:{valid:true,cycle:validateCycle(input)}}}catch(e){throw Object.assign(Error('Invalid cycle JSON'),{details:e.issues||[]})}
  case '/api/webhooks/dispatch':return {data:{success:false,statusCode:0,latencyMs:0,error:'No external webhook sent in this preview.'}};
  default:throw Error('Endpoint unavailable in offline preview.');
 }
}
export function cyclesCsv(cycles){
 const keys=['cycle_id','timestamp_utc','platform','status','views','likes','shares','retention_rate','simulated'];
 const csv=value=>'"'+String(value??'').replace(/^[=+\-@\t\r]/,s=>"'"+s).replaceAll('"','""')+'"';
 return [keys.join(','),...cycles.flatMap(c=>Object.entries(c.platforms).map(([name,p])=>[c.cycle_id,c.timestamp_utc,name,p.status,p.metrics_1h.views,p.metrics_1h.likes,p.metrics_1h.shares,p.metrics_1h.retentionRate,true].map(csv).join(',')))].join('\n');
}
