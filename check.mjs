// Imports approved public Care snapshots, preserves history and rebuilds GitHub Pages outputs.
// The Cloudflare trigger and GitHub schedule remain unchanged; browser refresh is every minute.
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from 'node:fs';
import {chooseSource,nowSeconds} from './care-shared.mjs';
import {buildSnapshot,rss,renderPage} from './build-status.mjs';
const cfg=JSON.parse(readFileSync('config.json','utf8'));
const OUT='site';
mkdirSync(OUT,{recursive:true});
const prev=existsSync(OUT+'/status.json')?JSON.parse(readFileSync(OUT+'/status.json','utf8')):{};
const selected=await chooseSource(cfg.careSources);
const now=nowSeconds();
const state=buildSnapshot(prev,selected,cfg,now);
writeFileSync(OUT+'/status.json',JSON.stringify(state,null,1)+'\n');
writeFileSync(OUT+'/incidents.xml',rss(state,cfg,now));
writeFileSync(OUT+'/index.html',renderPage(state,cfg,now));
for(const f of ['care-shared.mjs','live-status.mjs'])copyFileSync(f,OUT+'/'+f);
writeFileSync(OUT+'/CNAME',new URL(cfg.siteUrl).host+'\n');
writeFileSync(OUT+'/.nojekyll','');
console.log(selected.status?'Fresh sanitized Care snapshot imported.':'No fresh Care snapshot available; status unknown.');
