import {normalizeRules,DEFAULT_RULES} from '../src/engine/optimizer.js';
import {platformDetails,failModes} from './localApi.js';
const fakeUser={uid:'local-sample',displayName:'Sample workspace'};
let listener=()=>{}, data={videos:[],cycles:[],schedules:[],webhooks:[],logs:[]};
const makeId=()=>crypto.randomUUID(), now=()=>new Date().toISOString(), clone=value=>structuredClone(value);
const save=(kind,item)=>{const list=data[kind];list.unshift(item);if(list.length>100)list.length=100;return clone(item)};
const remove=(kind,id)=>{data[kind]=data[kind].filter(x=>x.id!==id)};
const update=(kind,id,patch)=>{const item=data[kind].find(x=>x.id===id);if(item)Object.assign(item,patch)};
const faultDefaults=Object.fromEntries(platformDetails.map(p=>[p.name,'none']));
export const DEFAULT_RULES_SETTINGS={...DEFAULT_RULES,faultModes:faultDefaults};
let rules=clone(DEFAULT_RULES_SETTINGS);
export async function initFirebase(){}
export function subscribeAuth(callback){listener=callback;callback(null);return()=>{listener=()=>{}}}
export async function signInWithGoogle(){listener(fakeUser)}
export async function logOut(){data={videos:[],cycles:[],schedules:[],webhooks:[],logs:[]};rules=clone(DEFAULT_RULES_SETTINGS);listener(null)}
export const listUserVideos=async()=>clone(data.videos);
export const createUserVideo=async(_,v)=>save('videos',{...v,id:makeId(),createdAt:now()});
export const deleteUserVideo=async(_,id)=>remove('videos',id);
export const listUserCycles=async()=>clone(data.cycles);
export const createUserCycle=async(_,cycle,meta)=>save('cycles',{...cycle,id:cycle.cycle_id,video_id:meta.videoId,video_title:'Sample clip',trigger_source:meta.triggerSource,...meta.stats,createdAt:now()});
export const deleteUserCycle=async(_,id)=>remove('cycles',id);
export const listUserSchedules=async()=>clone(data.schedules);
export const createUserSchedule=async(_,s)=>save('schedules',{...s,label:'Sample schedule',id:makeId(),runCount:0,createdAt:now()});
export const toggleUserSchedule=async(_,id,enabled)=>update('schedules',id,{enabled});
export const recordScheduleRun=async(_,s,cycleId)=>update('schedules',s.id,{lastRunAtMs:Date.now(),lastCycleId:cycleId,runCount:(s.runCount||0)+1,nextRunAtMs:Date.now()+(Number(s.intervalMinutes)||60)*60000,enabled:s.cadence!=='once'&&s.enabled});
export const deleteUserSchedule=async(_,id)=>remove('schedules',id);
export const listUserWebhooks=async()=>clone(data.webhooks);
export const createUserWebhook=async(_,s)=>save('webhooks',{id:makeId(),label:'Sample webhook',url:'https://example.invalid/webhook',events:s.events,enabled:s.enabled,hasSecret:false,createdAt:now()});
export const toggleUserWebhook=async(_,id,enabled)=>update('webhooks',id,{enabled});
export const deleteUserWebhook=async(_,id)=>remove('webhooks',id);
export const listUserWebhookLogs=async()=>clone(data.logs);
export const createUserWebhookLog=async(_,entry)=>save('logs',{...entry,id:makeId(),createdAt:now()});
export const getUserRulesSettings=async()=>clone(rules);
export const saveUserRulesSettings=async(_,r)=>{rules={...normalizeRules(r),faultModes:Object.fromEntries(Object.entries(faultDefaults).map(([p])=>[p,failModes.includes(r.faultModes?.[p])?r.faultModes[p]:'none']))};return clone(rules)};
