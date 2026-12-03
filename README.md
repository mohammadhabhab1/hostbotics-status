# HostBotics status

Public status page for HostBotics services: https://status.hostbotics.net

- `config.json` lists the services that are checked (public addresses only).
- `.github/workflows/status.yml` runs `check.mjs` every 5 minutes on GitHub Actions and publishes the page to the
  `gh-pages` branch (GitHub Pages, custom domain `status.hostbotics.net`).
- Outputs: `index.html` (the page), `status.json` (current state, 90-day uptime, incidents) and `incidents.xml`
  (RSS feed of incidents).
- A service is marked down when it fails twice in a row (15 seconds apart). An incident opens automatically and
  closes when the service is reachable again.

## Timer

GitHub's scheduled runs did not fire for this repository, so the checks are started every 5 minutes by a Cloudflare
Worker (`cloudflare-worker.js`, deployed as `hostbotics-status-cron` with a `*/5 * * * *` cron trigger). It calls the
workflow-dispatch API with a fine-grained token (secret `GH_TOKEN`, Actions read/write on this repository only).
The token expires after one year: create a new one and replace the Worker secret before then.
