export const SERVICES = [
  {id:'shared-hosting', name:'Shared hosting (Finland)'},
  {id:'client-portal', name:'Client portal'},
  {id:'website', name:'hostbotics.net'},
  {id:'vps-network', name:'VPS network'},
];
const names = new Map(SERVICES.map(s => [s.id, s.name]));
const valid = new Set(['up','degraded','down','unknown']);
const int = Number.isSafeInteger;
export const unknownServices = () => SERVICES.map(s => ({...s,status:'unknown',checked_at:null}));
export const nowSeconds = () => Math.floor(Date.now()/1000);
function fresh(doc, now, maxAge) {
  return doc?.schema_version === 1 && int(doc.generated_at) && doc.generated_at > 0 &&
    doc.generated_at <= now + 5 && now - doc.generated_at < maxAge;
}
export function normalizeStatus(input, now, maxAge=180) {
  const doc = input?.care ?? input;
  if (!fresh(doc, now, maxAge) || !Array.isArray(doc.services) || doc.services.length !== SERVICES.length) return null;
  const map = new Map();
  for (const s of doc.services) {
    if (!s || !names.has(s.id) || map.has(s.id) || !valid.has(s.status)) return null;
    const at = s.checked_at;
    if (at !== null && (!int(at) || at <= 0 || at > doc.generated_at + 5)) return null;
    if (s.status !== 'unknown' && at === null) return null;
    // The exporter already performs per-check freshness validation. Never accept an arbitrarily old non-unknown check.
    if (s.status !== 'unknown' && now-at >= (s.id==='shared-hosting'?660:180)) return null;
    map.set(s.id,{id:s.id,name:names.get(s.id),status:s.status,checked_at:at});
  }
  return {schema_version:1,generated_at:doc.generated_at,services:SERVICES.map(s=>map.get(s.id))};
}
export function normalizeIncidents(input, now, maxAge=180) {
  const doc = input?.care_incidents ?? input;
  if (!fresh(doc, now, maxAge) || !Array.isArray(doc.incidents)) return null;
  const list=[];
  for (const i of doc.incidents) {
    const id = SERVICES.find(s=>s.name===i?.service)?.id;
    if (!id || !int(i.started_at) || i.started_at <= 0 || i.started_at > now+5 ||
        !['ongoing','resolved'].includes(i.status)) return null;
    const end=i.resolved_at;
    if (i.status==='resolved' && (!int(end)||end<i.started_at||end>now+5)) return null;
    if(i.status==='ongoing' && end!==null) return null;
    list.push({id:id+'-'+i.started_at,service_id:id,service:names.get(id),started_at:i.started_at,status:i.status,resolved_at:end});
  }
  return {schema_version:1,generated_at:doc.generated_at,incidents:list};
}
export async function getJson(url) {
  const response = await fetch(url,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(4500)});
  if(!response.ok) throw new Error('Unavailable');
  return response.json();
}
// Prefer freshness over old snapshots. Missing incident data is explicitly separate from service state.
export async function chooseSource(sources, read=getJson, now=null) {
  for(const [index,source] of sources.entries()) {
    try {
      const raw=await read(source.status);
      const status=normalizeStatus(raw,now??nowSeconds(),source.maxAge??180);
      if(!status) continue;
      let incidents=null;
      try {
        incidents=normalizeIncidents(source.incidents===source.status?raw:await read(source.incidents),now??nowSeconds(),source.maxAge??180);
      } catch {}
      if(!incidents) {
        for(const alternate of sources.slice(index+1)) {
          try {
            incidents=normalizeIncidents(await read(alternate.incidents),now??nowSeconds(),alternate.maxAge??180);
            if(incidents)break;
          } catch {}
        }
      }
      return {status,incidents};
    } catch {}
  }
  return {status:null,incidents:null};
}
export function bannerFor(services) {
  const states=services.map(s=>s.status);
  if(states.length!==4) return {className:'unknown',text:'Status unknown'};
  if(states.includes('down')) return {className:'down',text:'Service disruption'};
  if(states.includes('degraded')) return {className:'degraded',text:'Degraded performance'};
  if(states.includes('unknown')) return {className:'unknown',text:'Status unknown'};
  return {className:'up',text:'All systems operational'};
}
export const LABEL = {up:'Operational',degraded:'Degraded',down:'Unavailable',unknown:'Status unknown'};
export function formatTime(at) {
  if (!Number.isSafeInteger(at)) return 'No recent check';
  const d=new Date(at*1000);
  return new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'}).format(d)+' UTC';
}
const endOf = i => i.resolved_at ?? Infinity;
function overlaps(a,b) {return a.service_id===b.service_id && a.started_at<=endOf(b) && b.started_at<=endOf(a);}
export function mergeIncidents(previous,incoming,services,now) {
  const result=previous.map(i=>({...i}));
  const observed=new Map(services.map(s=>[s.id,s]));
  for(const i of incoming??[]) {
    const matches=result.filter(old=>overlaps(old,i));
    if(!matches.length){result.push({...i});continue;}
    const start=Math.min(i.started_at,...matches.map(x=>x.started_at));
    const service=observed.get(i.service_id);
    let end=i.resolved_at;
    if(i.status==='ongoing' && service?.status!=='down') {
      const ends=matches.filter(x=>x.resolved_at!==null).map(x=>x.resolved_at);
      if(ends.length)end=Math.max(...ends);
    }
    const merged={...i,id:i.service_id+'-'+start,started_at:start,status:end===null?'ongoing':'resolved',resolved_at:end};
    for(const old of matches)result.splice(result.indexOf(old),1);
    result.push(merged);
  }
  for(const i of result) {
    const service=observed.get(i.service_id);
    if(i.status==='ongoing' && service?.status==='up' && service.checked_at>=i.started_at) {
      i.status='resolved';i.resolved_at=service.checked_at;
    }
  }
  return result.filter(i=>i.status==='ongoing'||now-i.started_at<=90*86400).sort((a,b)=>b.started_at-a.started_at);
}
