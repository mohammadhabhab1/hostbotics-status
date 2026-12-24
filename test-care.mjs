import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SERVICES,normalizeStatus,normalizeIncidents,chooseSource,bannerFor,unknownServices,mergeIncidents} from './care-shared.mjs';
import {buildSnapshot,renderPage,rss} from './build-status.mjs';
const t=Date.parse('2026-12-23T13:30:00Z')/1000;
const cfg=JSON.parse(readFileSync('config.json','utf8'));
const prev={started:'2026-12-05T00:00:00Z',components:{website:{days:{'2026-12-22':{checks:10,up:10}}},'client-area':{days:{'2026-12-22':{checks:10,up:9}}},ordering:{days:{'2026-12-22':{checks:10,up:10}}}},incidents:[]};
const doc=(states=['up','up','up','up'],at=t)=>({schema_version:1,generated_at:at,services:SERVICES.map((s,i)=>({...s,status:states[i],checked_at:states[i]==='unknown'?null:at}))});
const inc=(list=[],at=t)=>({schema_version:1,generated_at:at,incidents:list});
const incident={service:'Client portal',started_at:t-600,status:'ongoing',resolved_at:null};
const checks=[];
const test=(name,fn)=>{fn();checks.push(name);console.log('PASS:',name);};
test('strict allowlist and privacy',()=>{
  const x=doc();x.services[0].client='PRIVATE';x.services[0].msg='PRIVATE';
  assert.ok(!JSON.stringify(normalizeStatus(x,t)).includes('PRIVATE'));
  assert.equal(normalizeStatus({...x,services:x.services.concat(x.services[0])},t),null);
  assert.equal(normalizeStatus(doc(['up','up','up','bogus']),t),null);
});
test('stale, future and invalid status rejected',()=>{
  assert.equal(normalizeStatus(doc(undefined,t-180),t),null);
  assert.equal(normalizeStatus(doc(undefined,t+6),t),null);
  assert.equal(normalizeStatus({schema_version:1,generated_at:t,services:[]},t),null);
});
test('no all-OK for unknown/degraded/down',()=>{
  assert.equal(bannerFor(unknownServices()).className,'unknown');
  assert.equal(bannerFor(doc(['up','up','up','unknown']).services).className,'unknown');
  assert.equal(bannerFor(doc(['up','up','degraded','up']).services).className,'degraded');
  assert.equal(bannerFor(doc(['up','unknown','down','up']).services).className,'down');
});
const sources=['primary','main','backup'].map(s=>({status:s+'/status',incidents:s+'/incidents'}));
const calls=[];
const selected=await chooseSource(sources,async url=>{
  calls.push(url);if(url==='primary/status')return doc(undefined,t-600);if(url==='main/status')throw new Error('offline');
  return url.endsWith('/status')?doc(['up','down','up','degraded']):inc([incident]);
},t);
test('fallback order and invalid source handling',()=>{
  assert.deepEqual(calls,['primary/status','main/status','backup/status','backup/incidents']);
  assert.equal(selected.status.services[1].status,'down');
  assert.equal(selected.incidents.incidents.length,1);
});
const noSource=await chooseSource(sources,async()=>{throw Error('offline');},t);
test('all sources unavailable returns unknown',()=>assert.equal(noSource.status,null));
const sourceOkWithoutInc=await chooseSource(sources,async url=>{if(url.endsWith('status'))return doc();throw Error('missing');},t);
test('incident outage does not hide valid service state',()=>{assert.ok(sourceOkWithoutInc.status);assert.equal(sourceOkWithoutInc.incidents,null);});
const alternateIncident=await chooseSource(sources,async url=>{
  if(url==='primary/status')return doc();
  if(url==='main/incidents')return inc([incident]);
  throw Error('offline');
},t);
test('incident feed has independent fallback',()=>{
  assert.ok(alternateIncident.status);assert.equal(alternateIncident.incidents.incidents.length,1);
});
test('private incident fields discarded',()=>{
  const v=normalizeIncidents(inc([{...incident,msg:'PRIVATE',client:'PRIVATE'}]),t);
  assert.ok(!JSON.stringify(v).includes('PRIVATE'));
});
const first=buildSnapshot(prev,selected,cfg,t);
const next=buildSnapshot(first,selected,cfg,t+10);
test('preserve uptime history and avoid duplicate sample',()=>{
  assert.equal(Object.keys(first.components.website.days).length,Object.keys(prev.components.website.days).length+1);
  assert.deepEqual(first.components.website.days,next.components.website.days);
  assert.deepEqual(first.legacy_history.ordering,prev.components.ordering.days);
  assert.equal(Object.keys(first.components).length,4);
});
test('no uptime observations for unknown',()=>{
  const lost=buildSnapshot(first,noSource,cfg,t+60);
  assert.equal(lost.overall,'unknown');assert.equal(lost.care,null);
  assert.deepEqual(first.components.website.days,lost.components.website.days);
});
test('overlapping outages from replicas merge',()=>{
  const incoming=normalizeIncidents(inc([{...incident,started_at:t-540}]),t).incidents;
  const merged=mergeIncidents(first.incidents,incoming,selected.status.services,t);
  assert.equal(merged.length,1);assert.equal(merged[0].started_at,t-600);
});
test('known recovery resolves incident and RSS reflects resolution without error details',()=>{
  const recovered=buildSnapshot(first,{status:doc(),incidents:normalizeIncidents(inc([{...incident,status:'resolved',resolved_at:t}]),t)},cfg,t+60);
  assert.equal(recovered.incidents[0].status,'resolved');
  assert.match(rss(recovered,cfg,t),/\(resolved\)/);
  assert.ok(!rss(recovered,cfg,t).includes('PRIVATE'));
});
test('static HTML fails safely before browser starts',()=>{
 const html=renderPage(first,cfg,t);
 assert.ok(html.includes('Status unknown'));
 assert.ok(!html.includes('All systems operational'));
 assert.ok(html.includes('live-status.mjs'));
});
test('production source guard on main only',()=>{
 assert.ok(readFileSync('.github/workflows/status.yml','utf8').includes("if: github.ref == 'refs/heads/main'"));
});
console.log(checks.length+' tests passed.');
