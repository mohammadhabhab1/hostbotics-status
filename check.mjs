// HostBotics status checker. Runs every 5 minutes on GitHub Actions (see .github/workflows/status.yml).
// Reads the previous state from ./site/status.json (the published gh-pages branch), checks every component in
// config.json, opens or resolves incidents, and writes the static site into ./site:
//   index.html      the public status page (fully rendered HTML, no JavaScript needed)
//   status.json     current state, 90-day daily uptime per component, incidents (machine-readable)
//   incidents.xml   RSS 2.0 feed of incidents (machine-readable incident feed)
//   history/        one page per incident is not needed: every incident is on the main page and in the feed
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';

const cfg = JSON.parse(readFileSync('config.json', 'utf8'));
const OUT = 'site';
const DAYS = 90;
const now = new Date();
const today = now.toISOString().slice(0, 10);
mkdirSync(OUT, { recursive: true });

const prev = existsSync(`${OUT}/status.json`) ? JSON.parse(readFileSync(`${OUT}/status.json`, 'utf8')) : {};
const state = {
  started: prev.started || now.toISOString(),
  components: prev.components || {},
  incidents: prev.incidents || [],
};

async function probe(c) {
  const t0 = Date.now();
  try {
    const res = await fetch(c.url, { redirect: 'follow', signal: AbortSignal.timeout(20000), headers: { 'user-agent': 'HostBoticsStatus/1.0 (+https://status.hostbotics.net)' } });
    const ms = Date.now() - t0;
    if (res.status >= 400) return { up: false, ms, reason: `HTTP ${res.status}` };
    if (c.keyword) {
      const body = await res.text();
      if (!body.includes(c.keyword)) return { up: false, ms, reason: 'Unexpected page content' };
    }
    return { up: true, ms };
  } catch (e) {
    return { up: false, ms: Date.now() - t0, reason: e.name === 'TimeoutError' ? 'Timed out' : 'Connection failed' };
  }
}

async function check(c) {
  let r = await probe(c);
  if (!r.up) { await new Promise((s) => setTimeout(s, 15000)); r = await probe(c); } // retry once: ignore one-off blips
  return r;
}

const results = await Promise.all(cfg.components.map(async (c) => [c, await check(c)]));

for (const [c, r] of results) {
  const s = state.components[c.id] || { days: {} };
  const d = s.days[today] || { checks: 0, up: 0 };
  d.checks += 1; if (r.up) d.up += 1;
  s.days[today] = d;
  // keep 90 days
  for (const k of Object.keys(s.days)) if ((now - new Date(k + 'T00:00:00Z')) / 864e5 > DAYS) delete s.days[k];
  s.status = r.up ? 'operational' : 'down';
  s.ms = r.ms;
  s.checked = now.toISOString();
  state.components[c.id] = s;

  const open = state.incidents.find((i) => i.component === c.id && !i.resolved);
  if (!r.up && !open) {
    state.incidents.unshift({
      id: `${c.id}-${now.getTime()}`, component: c.id, title: `${c.name} unavailable`, started: now.toISOString(),
      updates: [{ at: now.toISOString(), text: `Our automated checks found ${c.name.toLowerCase()} unreachable (${r.reason}). We are investigating.` }],
    });
  } else if (r.up && open) {
    open.resolved = now.toISOString();
    open.updates.push({ at: now.toISOString(), text: `${c.name} is reachable again. This incident is resolved.` });
  }
}
// keep incidents from the last 90 days (and any still open)
state.incidents = state.incidents.filter((i) => !i.resolved || (now - new Date(i.started)) / 864e5 <= DAYS).slice(0, 100);
state.updated = now.toISOString();

// ---- outputs ----
const name = Object.fromEntries(cfg.components.map((c) => [c.id, c.name]));
const pct = (s) => {
  const v = Object.values(s.days || {}); const ch = v.reduce((a, d) => a + d.checks, 0); const up = v.reduce((a, d) => a + d.up, 0);
  return ch ? (Math.floor((up / ch) * 100000) / 1000).toFixed(3) : null;
};
writeFileSync(`${OUT}/status.json`, JSON.stringify({
  page: { name: cfg.title, url: cfg.siteUrl, updated: state.updated }, started: state.started,
  overall: Object.values(state.components).every((s) => s.status === 'operational') ? 'operational' : 'degraded',
  components: Object.fromEntries(cfg.components.map((c) => [c.id, { name: c.name, ...state.components[c.id], uptime90: pct(state.components[c.id]) }])),
  incidents: state.incidents,
}, null, 1));

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (iso) => { const d = new Date(iso); return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const fmt = (iso) => { const d = new Date(iso); return `${day(iso)}, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`; };

writeFileSync(`${OUT}/incidents.xml`, `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>${esc(cfg.title)}: incidents</title>
<link>${cfg.siteUrl}/</link>
<atom:link href="${cfg.siteUrl}/incidents.xml" rel="self" type="application/rss+xml" />
<description>Incidents affecting HostBotics services, from automated checks every 5 minutes.</description>
<language>en</language>
<lastBuildDate>${now.toUTCString()}</lastBuildDate>
${state.incidents.map((i) => `<item>
<title>${esc(i.title)}${i.resolved ? ' (resolved)' : ''}</title>
<link>${cfg.siteUrl}/#${esc(i.id)}</link>
<guid isPermaLink="false">${esc(i.id)}</guid>
<pubDate>${new Date(i.started).toUTCString()}</pubDate>
<category>${esc(name[i.component] || i.component)}</category>
<description>${esc(i.updates.map((u) => `${fmt(u.at)}: ${u.text}`).join(' | '))}</description>
</item>`).join('\n')}
</channel>
</rss>
`);

// 90-day bars, oldest first
const dayList = Array.from({ length: DAYS }, (_, k) => new Date(now.getTime() - (DAYS - 1 - k) * 864e5).toISOString().slice(0, 10));
const bar = (s) => dayList.map((d) => {
  const x = s.days?.[d];
  if (!x) return `<i class="b nodata" title="${d}: no data"></i>`;
  const p = x.up / x.checks;
  const cls = p >= 0.9999 ? 'ok' : p >= 0.99 ? 'minor' : 'major';
  return `<i class="b ${cls}" title="${d}: ${(p * 100).toFixed(2)}% uptime"></i>`;
}).join('');
const allUp = Object.values(state.components).every((s) => s.status === 'operational');
const openInc = state.incidents.filter((i) => !i.resolved);

writeFileSync(`${OUT}/index.html`, `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(cfg.title)}</title>
<meta name="description" content="Live status and uptime history for HostBotics services, checked every 5 minutes.">
<link rel="alternate" type="application/rss+xml" title="HostBotics incidents" href="${cfg.siteUrl}/incidents.xml">
<link rel="alternate" type="application/json" title="HostBotics status" href="${cfg.siteUrl}/status.json">
<link rel="canonical" href="${cfg.siteUrl}/">
<meta http-equiv="refresh" content="300">
<style>
:root{--ink:#0f172a;--mut:#64748b;--line:#e3e6ef;--bg:#f4f5f9;--ok:#16a34a;--minor:#f59e0b;--major:#dc2626;--blue:#1d2bd8}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.w{max-width:860px;margin:0 auto;padding:32px 20px 48px}
header{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:28px}
header img{height:34px;width:auto}header a.s{color:var(--blue);font-weight:600;text-decoration:none}
.banner{border-radius:14px;padding:18px 22px;color:#fff;font-weight:700;font-size:18px;background:${allUp ? 'var(--ok)' : 'var(--major)'}}
.banner small{display:block;font-weight:400;font-size:13px;opacity:.9;margin-top:2px}
.card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:6px 22px;margin-top:20px}
.c{padding:16px 0;border-bottom:1px solid var(--line)}.c:last-child{border-bottom:0}
.c .top{display:flex;justify-content:space-between;align-items:baseline;gap:12px}.c h3{margin:0;font-size:16px}
.c .d{color:var(--mut);font-size:13px}.st{font-weight:600;font-size:14px}.st.operational{color:var(--ok)}.st.down{color:var(--major)}
.bars{display:flex;gap:2px;margin:10px 0 4px;height:32px}.b{flex:1;border-radius:2px;display:block}
.b.ok{background:var(--ok)}.b.minor{background:var(--minor)}.b.major{background:var(--major)}.b.nodata{background:#e2e8f0}
.leg{display:flex;justify-content:space-between;color:var(--mut);font-size:12px}
h2{font-size:17px;margin:32px 0 0}.inc{padding:14px 0;border-bottom:1px solid var(--line)}.inc:last-child{border-bottom:0}
.inc h4{margin:0 0 4px;font-size:15px}.inc .u{color:var(--mut);font-size:13px;margin:2px 0}.tag{font-size:12px;font-weight:600;padding:1px 8px;border-radius:999px;margin-left:6px}
.tag.res{background:#dcfce7;color:#166534}.tag.open{background:#fee2e2;color:#991b1b}
footer{margin-top:28px;color:var(--mut);font-size:13px;display:flex;flex-wrap:wrap;gap:6px 18px}footer a{color:var(--blue)}
@media (max-width:560px){.bars{height:26px;gap:1px}}
</style></head><body><div class="w">
<header><a href="${cfg.brandUrl}"><img src="${cfg.logo}" alt="HostBotics"></a><a class="s" href="${cfg.supportUrl}">Get support</a></header>
<div class="banner">${allUp ? 'All systems operational' : `${openInc.length} service${openInc.length === 1 ? '' : 's'} affected`}<small>Checked every 5 minutes · last check ${fmt(state.updated)}</small></div>
<div class="card">${cfg.components.map((c) => { const s = state.components[c.id]; const u = pct(s); return `<div class="c">
<div class="top"><div><h3>${esc(c.name)}</h3><div class="d">${esc(c.description || '')}</div></div><div class="st ${s.status}">${s.status === 'operational' ? 'Operational' : 'Unavailable'}</div></div>
<div class="bars" aria-label="Daily uptime, last ${DAYS} days">${bar(s)}</div>
<div class="leg"><span>${DAYS} days ago</span><span>${u ? `${u}% uptime` : ''}</span><span>Today</span></div></div>`; }).join('')}</div>
<h2>Incident history</h2>
<div class="card">${state.incidents.length ? state.incidents.slice(0, 30).map((i) => `<div class="inc" id="${esc(i.id)}"><h4>${esc(i.title)}<span class="tag ${i.resolved ? 'res' : 'open'}">${i.resolved ? 'Resolved' : 'Ongoing'}</span></h4>
${i.updates.map((u) => `<p class="u"><strong>${fmt(u.at)}</strong> · ${esc(u.text)}</p>`).join('')}</div>`).join('') : `<div class="inc"><p class="u">No incidents in the last ${DAYS} days.</p></div>`}</div>
<footer><span>Monitoring since ${day(state.started)}</span><a href="${cfg.siteUrl}/incidents.xml">Incident feed (RSS)</a><a href="${cfg.siteUrl}/status.json">status.json</a><a href="${cfg.brandUrl}terms/">Uptime guarantee (terms 2.5)</a></footer>
</div></body></html>
`);
writeFileSync(`${OUT}/CNAME`, new URL(cfg.siteUrl).host + '\n');
writeFileSync(`${OUT}/.nojekyll`, '');
console.log(results.map(([c, r]) => `${c.id}: ${r.up ? 'up' : 'DOWN ' + r.reason} ${r.ms}ms`).join('\n'));
