// Cloudflare Worker "hostbotics-status-cron": starts the status checks every 5 minutes.
// GitHub's own schedule for this repository is unreliable, so this Worker's cron trigger (*/5 * * * *) asks GitHub
// to run the "Status checks" workflow. Needs one secret, GH_TOKEN: a fine-grained GitHub token limited to the
// hostbotics-status repository with "Actions: Read and write" permission. Free on Cloudflare's Workers free plan.
const DISPATCH = 'https://api.github.com/repos/mohammadhabhab1/hostbotics-status/actions/workflows/status.yml/dispatches';

async function dispatch(env) {
  const res = await fetch(DISPATCH, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.GH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'hostbotics-status-cron',
    },
    body: JSON.stringify({ ref: 'main' }),
  });
  if (res.status !== 204) console.log(`dispatch failed: HTTP ${res.status} ${await res.text()}`);
  return res.status;
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(dispatch(env));
  },
  async fetch() {
    return new Response('HostBotics status timer. The status page is at https://status.hostbotics.net/\n', { status: 200 });
  },
};
