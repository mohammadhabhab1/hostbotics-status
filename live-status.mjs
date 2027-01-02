import {chooseSource,unknownServices,bannerFor,LABEL,formatTime,mergeIncidents} from './care-shared.mjs';
const config=JSON.parse(document.getElementById('care-config').textContent);
let history=config.incidents;
let running=false;
const text=(el,str)=>{el.textContent=str;};
function renderIncidents(incidents, unavailable) {
  const card=document.getElementById('incident-list');
  card.replaceChildren();
  if(unavailable) {
    const notice=document.createElement('p');notice.className='u';text(notice,'Live incident updates unavailable. Showing recorded history.');card.append(notice);
  }
  if(!incidents.length) {
    const row=document.createElement('div');row.className='inc';
    const p=document.createElement('p');p.className='u';
    text(p,unavailable?'No recorded incidents available.':'No incidents in the last 90 days.');row.append(p);card.append(row);return;
  }
  for(const i of incidents.slice(0,30)) {
    const row=document.createElement('div');row.className='inc';row.id=i.id;
    const h=document.createElement('h4');text(h,i.service+' unavailable');
    const tag=document.createElement('span');tag.className='tag '+(i.status==='resolved'?'res':'open');text(tag,i.status==='resolved'?'Resolved':'Ongoing');h.append(tag);row.append(h);
    const started=document.createElement('p');started.className='u';text(started,'Started '+formatTime(i.started_at));row.append(started);
    if(i.resolved_at!==null){const p=document.createElement('p');p.className='u';text(p,'Resolved '+formatTime(i.resolved_at));row.append(p);}
    card.append(row);
  }
}
function renderServices(services, generatedAt) {
  const banner=bannerFor(services);const box=document.getElementById('status-banner');
  box.className='banner '+banner.className;text(document.getElementById('banner-text'),banner.text);
  text(document.getElementById('banner-time'), generatedAt===null?'Monitoring data unavailable · refreshes every minute':'Refreshes every minute · updated '+formatTime(generatedAt)+(services.some(s=>s.status==='unknown')?' · Some data unavailable':''));
  for(const s of services){
    const row=document.getElementById('service-'+s.id);
    const label=row.querySelector('.st');label.className='st '+s.status;text(label,LABEL[s.status]);
    text(row.querySelector('.d'),s.checked_at===null?'No recent check': 'Last checked '+formatTime(s.checked_at));
  }
}
async function update(){
  if(running)return;running=true;
  try {
    const selected=await chooseSource(config.sources);
    renderServices(selected.status?.services??unknownServices(),selected.status?.generated_at??null);
    if(selected.status && selected.incidents)history=mergeIncidents(history,selected.incidents.incidents,selected.status.services,Math.floor(Date.now()/1000));
    renderIncidents(history,!selected.incidents);
  } finally { running=false; }
}
update();setInterval(update,60000);
