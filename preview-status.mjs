// Private preview from a published snapshot file. No live requests or publishing.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {SERVICES,unknownServices,normalizeIncidents} from './care-shared.mjs';
import {buildSnapshot,renderPage,rss} from './build-status.mjs';
const [baselinePath,out='preview-local']=process.argv.slice(2);
if(!baselinePath)throw new Error('Usage: node preview-status.mjs PATH_TO_OLD_STATUS_JSON [OUTPUT_DIRECTORY]');
const cfg=JSON.parse(readFileSync('config.json','utf8'));
const prev=JSON.parse(readFileSync(baselinePath,'utf8'));
const t=Math.floor(Date.now()/1000);
function mock(states){
 return {schema_version:1,generated_at:t,services:SERVICES.map((s,i)=>({...s,status:states[i],checked_at:states[i]==='unknown'?null:t}))};
}
const incident={schema_version:1,generated_at:t,incidents:[{service:'Client portal',started_at:t-600,status:'ongoing',resolved_at:null}]};
const mixed=mock(['up','down','up','degraded']);
const good=mock(['up','up','up','up']);
const state=buildSnapshot(prev,{status:mixed,incidents:normalizeIncidents(incident,t)},cfg,t);
mkdirSync(out,{recursive:true});
writeFileSync(out+'/index.html',renderPage(state,cfg,t,{services:mixed.services}));
writeFileSync(out+'/all-operational.html',renderPage(buildSnapshot(prev,{status:good,incidents:{schema_version:1,generated_at:t,incidents:[]}},cfg,t),cfg,t,{services:good.services}));
writeFileSync(out+'/unknown.html',renderPage(buildSnapshot(prev,{status:null,incidents:null},cfg,t),cfg,t,{services:unknownServices()}));
writeFileSync(out+'/example-status.json',JSON.stringify(mixed,null,2)+'\n');
writeFileSync(out+'/example-incidents.xml',rss(state,cfg,t));
console.log('Private previews created in '+out);
