// Run with PRODUCK_API_KEY set in the environment. Prints no request headers or secrets.
const BASE = 'https://agentic.tryproduck.com/api/v1';
const KEY = process.env.PRODUCK_API_KEY;
if (!KEY) {
  console.error('Set PRODUCK_API_KEY before running this script.');
  process.exit(1);
}

function shape(value) {
  if (Array.isArray(value)) return { type: 'array', length: value.length, first: value.length ? shape(value[0]) : null };
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key,
      item && typeof item === 'object' ? shape(item) : typeof item
    ]));
  }
  return typeof value;
}

(async () => {
  try {
    const response = await fetch(`${BASE}/call`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ route_id: 'github:get:/repos/{owner}/{repo}', path_params: { owner: 'lodash', repo: 'lodash' } }),
      signal: AbortSignal.timeout(10000)
    });
    const body = await response.json().catch(() => null);
    console.log(JSON.stringify({ status: response.status, responseShape: shape(body) }, null, 2));
  } catch (error) {
    console.log(JSON.stringify({ status: 'request failed', error: error.name === 'TimeoutError' ? 'Timed out' : error.message }, null, 2));
  }
})();
