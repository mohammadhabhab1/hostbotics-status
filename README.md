# HostBotics status — Care integration draft

Public status page: https://status.hostbotics.net. The existing GitHub Actions and Cloudflare Worker schedules are retained. The main-branch Action, after approval, imports sanitized public Care snapshots instead of running independent outage checks and rewrites gh-pages as before. Non-main workflow runs cannot publish.

## Private review

Run `node test-care.mjs` on Node 20 or later. For a static, fully offline-status mock preview using a saved previous status JSON:

    node preview-status.mjs /path/to/old/status.json ./preview-local

The preview uses mock current statuses and incidents and the supplied historical availability data. It writes no remote data. Production HTML starts at "Status unknown" before browser validation. The browser refreshes every 60 seconds, with priority: fresh same-origin snapshot (120-second age limit), then main Care file, then backup Care file (180-second limit each). Incident feed fallback is independent. An unavailable/stale source never becomes operational by default.

## Public data contract

Care supplies schema_version 1, generated_at and exactly four service records (id, approved name, status, checked_at). Timestamps are Unix seconds. Status is up/degraded/down/unknown. Incident documents contain generated_at and recognized service, start time, status and optional resolution time. The page imports only allowlisted fields. Raw monitoring state, credentials, private checks and error messages are never published. Direct browser fallback necessarily uses public HTTPS endpoint addresses, including the already-public IP heartbeat host, in routing configuration but not as service-record fields.

Existing 90-day website and client-area availability counts are carried forward; the old ordering history is retained in legacy_history.ordering (not a fifth current service). New services start with no fabricated historical data. A degraded service is still reachable and counts as available; unknown is excluded. The same observation is not counted twice. The existing incidents.xml feed remains, updated on the existing five-minute publishing cadence. The page also displays current sanitized incidents from Care; overlapping outages across node fallbacks are reconciled.

## Not deployed — prerequisites for approval

- Review the proposed mapping and wording using the private preview. The two VPS port checks are not full network coverage.
- Confirm HTTP website/portal/ordering probes and independent bounded timeout on both Care nodes. Existing alert configuration and tokens must remain unchanged.
- Validate the revised PHP exporter with synthetic tests on a private copy; test actual data privately and review the generated fields before exposing it.
- Back up both Care copies, deploy the reviewed module and guarded hook, and expose only status.json and incidents.json. The Combined route is currently exact-path heartbeat-only; add the two exact paths via dynamic Traefik configuration without restarting. Add no-cache and scoped Access-Control-Allow-Origin for the status-page origin on both nodes. Do not expose state.json or config.php. Verify external HTTPS, CORS and freshness from both nodes.
- Only after approval and successful staging verification, merge the feature branch into main and allow the existing Action to publish. Do not edit or force push gh-pages by hand.
- No GitHub or Cloudflare secret changes are required. The existing Worker uses a configured repository-limited GH_TOKEN to dispatch the main workflow; never expose that token.

Original design, links, footer, uptime bars, Pages publishing scheme and RSS feed are retained. Additional new service rows, status wording and archive policy require approval; this is a draft.
