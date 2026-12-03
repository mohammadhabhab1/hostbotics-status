# HostBotics status

Public status page for HostBotics services: https://status.hostbotics.net

- `config.json` lists the services that are checked (public addresses only).
- `.github/workflows/status.yml` runs `check.mjs` every 5 minutes on GitHub Actions and publishes the page to the
  `gh-pages` branch (GitHub Pages, custom domain `status.hostbotics.net`).
- Outputs: `index.html` (the page), `status.json` (current state, 90-day uptime, incidents) and `incidents.xml`
  (RSS feed of incidents).
- A service is marked down when it fails twice in a row (15 seconds apart). An incident opens automatically and
  closes when the service is reachable again.
