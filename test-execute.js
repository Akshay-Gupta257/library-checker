// Set PRODUCK_API_KEY first, then run: node test-execute.js
// Prints only HTTP status and response structure; never prints headers or secrets.
const BASE = 'https://agentic.tryproduck.com/api/v1';
const KEY = process.env.PRODUCK_API_KEY;
if (!KEY) {
  console.error('Set PRODUCK_API_KEY before running this script.');
  process.exit(1);
}

function shape(value) {
  if (Array.isArray(value)) return { type: 'array', length: value.length, firstItem: value.length ? shape(value[0]) : null };
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key,
      item && typeof item === 'object' ? shape(item) : typeof item
    ]));
  }
  return typeof value;
}

(async () => {
  try {
    const response = await fetch(`${BASE}/execute`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: "async () => { const github = await produck.call({ route_id: 'github:get:/repos/{owner}/{repo}', path_params: { owner: 'lodash', repo: 'lodash' } }); const osv = await produck.call({ route_id: 'osv:post:/v1/query', body: { package: { ecosystem: 'npm', name: 'lodash' }, version: '4.17.20' } }); return { github, osv }; }"
      }),
      signal: AbortSignal.timeout(15000)
    });
    const body = await response.json().catch(() => null);
    const result = body?.result ?? body;
    console.log(JSON.stringify({
      status: response.status,
      responseShape: shape(body),
      github: {
        status: result?.github?.status ?? null,
        message: result?.github?.body?.message ?? null
      }
    }, null, 2));
  } catch (error) {
    console.log(JSON.stringify({ status: 'request failed', error: error.name === 'TimeoutError' ? 'Timed out' : error.message }, null, 2));
  }
})();
