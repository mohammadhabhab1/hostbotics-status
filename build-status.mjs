import {SERVICES,unknownServices,bannerFor,LABEL,formatTime,mergeIncidents} from './care-shared.mjs';
import {readFileSync} from 'node:fs';
const DAYS=90;
const names=new Map(SERVICES.map(x=>[x.id,x.name]));
const legacyMap={'website':'website','client-area':'client-portal','ordering':'client-portal'};
const iso=t=>new Date(t*1000).toISOString();
const fromIso=s=>typeof s==='string'?Math.floor(Date.parse(s)/1000):null;
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const safeJSON=o=>JSON.stringify(o).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026');
function safeDays(days,now) {
  const out={};
  for(const [day,d] of Object.entries(days??{})) {
    const at=Date.parse(day+'T00:00:00Z')/1000;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(at)||now-at>90*86400||at>now||!Number.isSafeInteger(d?.checks)||!Number.isSafeInteger(d?.up)||d.checks<=0||d.up<0||d.up>d.checks)continue;
    out[day]={checks:d.checks,up:d.up};
  }
  return out;
}
function previousIncidents(prev, now) {
  const records=[];
  for(const old of prev.incidents??[]) {
    const service=old.service_id??legacyMap[old.component];
    const start=old.started_at??fromIso(old.started);
    const end=old.resolved_at??fromIso(old.resolved)??null;
    if(!names.has(service)||!Number.isSafeInteger(start)||start<=0||start>now+5|| (end!==null&&(!Number.isSafeInteger(end)||end<start||end>now+5)))continue;
    records.push({id:service+'-'+start,service_id:service,service:names.get(service),started_at:start,status:end===null?'ongoing':'resolved',resolved_at:end});
  }
  return records;
}
function pct(days) {
  const v=Object.values(days);const checks=v.reduce((a,d)=>a+d.checks,0);const up=v.reduce((a,d)=>a+d.up,0);
  return checks?(Math.floor(up/checks*100000)/1000).toFixed(3):null;
}
export function buildSnapshot(prev, selected, cfg, now) {
  const services=selected.status?.services??unknownServices();
  const components={};
  for(const s of services) {
    const old=prev.components?.[s.id]??(s.id==='client-portal'?prev.components?.['client-area']:null)??{};
    const days=safeDays(old.days,now);
    let last=Number.isSafeInteger(old.last_counted_at)?old.last_counted_at:fromIso(old.checked);
    if(!Number.isSafeInteger(last))last=0;
    if(s.status!=='unknown'&&Number.isSafeInteger(s.checked_at)&&s.checked_at>last) {
      const day=iso(s.checked_at).slice(0,10);const d=days[day]??{checks:0,up:0};
      d.checks++;if(s.status!=='down')d.up++;days[day]=d;last=s.checked_at;
    }
    components[s.id]={name:s.name,days,status:s.status==='up'?'operational':s.status,checked:s.checked_at===null?null:iso(s.checked_at),last_counted_at:last,uptime90:pct(days)};
  }
  const archive=safeDays(prev.legacy_history?.ordering??prev.components?.ordering?.days,now);
  const incidents=mergeIncidents(previousIncidents(prev,now),selected.incidents?.incidents,services,now);
  // A same-origin primary response contains current Care data only when it was actually available;
  // the browser still checks its generated_at before using it.
  return {page:{name:cfg.title,url:cfg.siteUrl,updated:iso(now)},started:prev.started??iso(now),
    overall:bannerFor(services).className==='up'?'operational':bannerFor(services).className,
    components,legacy_history:{ordering:archive},incidents,
    care:selected.status,care_incidents:selected.incidents?{schema_version:1,generated_at:selected.incidents.generated_at,incidents}:null};
}
export function rss(state,cfg,now) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>${esc(cfg.title)}: incidents</title>
<link>${esc(cfg.siteUrl)}/</link>
<atom:link href="${esc(cfg.siteUrl)}/incidents.xml" rel="self" type="application/rss+xml" />
<description>Incidents affecting HostBotics services, from automated monitoring.</description>
<language>en</language>
<lastBuildDate>${new Date(now*1000).toUTCString()}</lastBuildDate>
${state.incidents.map(i=>`<item>
<title>${esc(i.service)} unavailable${i.status==='resolved'?' (resolved)':''}</title>
<link>${esc(cfg.siteUrl)}/#${esc(i.id)}</link>
<guid isPermaLink="false">${esc(i.id)}</guid>
<pubDate>${new Date(i.started_at*1000).toUTCString()}</pubDate>
<category>${esc(i.service)}</category>
<description>${esc('Started '+formatTime(i.started_at)+(i.resolved_at===null?' | Ongoing':' | Resolved '+formatTime(i.resolved_at)))}</description>
</item>`).join('\n')}
</channel>
</rss>
`;
}
const CSS=readFileSync(new URL('./status-style.css',import.meta.url),'utf8');
function dayLabel(value) {
  try {return new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(value));} catch {return 'Unknown';}
}
export function renderPage(state,cfg,now,preview=null) {
  // Fail closed: the published HTML never claims healthy status without a successful browser refresh.
  const services=preview?.services??unknownServices();
  const banner=bannerFor(services);
  const dayList=Array.from({length:DAYS},(_,k)=>iso(now-(DAYS-1-k)*86400).slice(0,10));
  const bars=s=>dayList.map(date=>{
    const d=s.days?.[date];if(!d)return `<i class="b nodata" title="${date}: no data"></i>`;
    const p=d.up/d.checks,cls=p>=.9999?'ok':p>=.99?'minor':'major';
    return `<i class="b ${cls}" title="${date}: ${(p*100).toFixed(2)}% uptime"></i>`;
  }).join('');
  const incidents=state.incidents.slice(0,30).map(i=>`<div class="inc" id="${esc(i.id)}"><h4>${esc(i.service)} unavailable<span class="tag ${i.status==='resolved'?'res':'open'}">${i.status==='resolved'?'Resolved':'Ongoing'}</span></h4><p class="u">Started ${esc(formatTime(i.started_at))}</p>${i.resolved_at!==null?`<p class="u">Resolved ${esc(formatTime(i.resolved_at))}</p>`:''}</div>`).join('');
  const options={sources:[{status:'./status.json',incidents:'./status.json',maxAge:120},...cfg.careSources],incidents:state.incidents};
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(cfg.title)}${preview?' — private preview':''}</title>
<meta name="description" content="Live status and uptime history for HostBotics services, refreshed every minute.">
<link rel="alternate" type="application/rss+xml" title="HostBotics incidents" href="${esc(cfg.siteUrl)}/incidents.xml">
<link rel="alternate" type="application/json" title="HostBotics status" href="${esc(cfg.siteUrl)}/status.json">
<link rel="canonical" href="${esc(cfg.siteUrl)}/">
<style>${CSS}</style></head><body><div class="w">
<header><a href="${esc(cfg.brandUrl)}"><img src="${esc(cfg.logo)}" alt="HostBotics"></a><a class="s" href="${esc(cfg.supportUrl)}">Get support</a></header>
${preview?'<p class="preview-note">PRIVATE PREVIEW · Simulated current statuses and incidents, not live monitoring.</p>':''}
<div class="banner ${banner.className}" id="status-banner" role="status" aria-live="polite"><span id="banner-text">${esc(banner.text)}</span><small id="banner-time">${preview?'Refreshes every minute · example data':'Monitoring data unavailable · refreshes every minute'}</small></div>
<div class="card">${services.map(c=>{const s=state.components[c.id];const u=s?.uptime90;return `<div class="c" id="service-${c.id}">
<div class="top"><div><h3>${esc(c.name)}</h3><div class="d">${c.checked_at===null?'No recent check':'Last checked '+esc(formatTime(c.checked_at))}</div></div><div class="st ${c.status}">${LABEL[c.status]}</div></div>
<div class="bars" aria-label="Daily uptime, last ${DAYS} days">${bars(s??{})}</div>
<div class="leg"><span>${DAYS} days ago</span><span>${u?`${u}% uptime`:''}</span><span>Today</span></div></div>`;}).join('')}</div>
<h2>Incident history</h2>
<div class="card" id="incident-list">${!preview?'<p class="u">Live incident updates pending. Showing recorded history.</p>':''}${incidents||'<div class="inc"><p class="u">No recorded incidents.</p></div>'}</div>
<footer><span>Monitoring since ${esc(dayLabel(state.started))}</span><a href="${esc(cfg.siteUrl)}/incidents.xml">Incident feed (RSS)</a><a href="${esc(cfg.siteUrl)}/status.json">status.json</a><a href="${esc(cfg.brandUrl)}terms/">Uptime guarantee (terms 2.5)</a></footer>
</div>
${preview?'':`<script type="application/json" id="care-config">${safeJSON(options)}</script><script type="module" src="./live-status.mjs"></script>`}
</body></html>`;
}
