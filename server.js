const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = process.env.PORT || 3000;
const BASE = 'https://agentic.tryproduck.com/api/v1';

function send(res, status, data, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(type.startsWith('application/json') ? JSON.stringify(data) : data);
}

async function produck(routeId, params = {}) {
  const key = process.env.PRODUCK_API_KEY;
  if (!key) throw Object.assign(new Error('PRODUCK_API_KEY is missing.'), { status: 401 });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(`${BASE}/call`, {
      method: 'POST', signal: controller.signal,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ route_id: routeId, ...params })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.message || data.error || `Produck returned HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return data;
  } finally { clearTimeout(timer); }
}

async function githubDirect(parts) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(`https://api.github.com/repos/${encodeURIComponent(parts.owner)}/${encodeURIComponent(parts.repo)}`, {
      headers: { 'User-Agent': 'Library-Checker/1.0', Accept: 'application/vnd.github+json' },
      signal: controller.signal
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(body.message || `GitHub returned HTTP ${response.status}.`), { status: response.status });
    return body;
  } finally { clearTimeout(timer); }
}

function isRateLimit(status, body) {
  return status === 403 && /rate limit/i.test(String(body?.message || ''));
}

function unwrap(result) {
  if (!result || typeof result !== 'object') throw new Error('Produck returned an invalid response.');
  const status = Number(result.status);
  if (!Number.isInteger(status) || status < 200 || status >= 300) {
    const error = new Error(`Upstream service returned HTTP ${Number.isInteger(status) ? status : 'unknown'}.`);
    error.upstreamStatus = status;
    throw error;
  }
  return { body: result.body, truncated: result.body_truncated === true };
}

function repoParts(input) {
  try {
    const url = new URL(input);
    if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== 'github.com') return null;
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length !== 2) return null;
    const [owner, repo] = parts;
    return { owner, repo: repo.replace(/\.git$/i, '') };
  } catch { return null; }
}

const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (req.method === 'GET' && pathname === '/') {
    return send(res, 200, fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8'), 'text/html; charset=utf-8');
  }
  if (req.method !== 'POST' || pathname !== '/check') return send(res, 404, { error: 'Page not found.' });
  let input = '';
  try {
    for await (const chunk of req) {
      input += chunk;
      if (input.length > 10000) return send(res, 413, { error: 'Request is too large.' });
    }
    const form = JSON.parse(input || '{}');
    const parts = repoParts(String(form.repoUrl || '').trim());
    const name = String(form.packageName || '').trim();
    const version = String(form.version || '').trim();
    if (!parts) return send(res, 400, { error: 'Enter a GitHub URL like https://github.com/owner/repository.' });
    if (!name || !version) return send(res, 400, { error: 'Enter the npm package name and version.' });

    let repo;
    let githubSource = 'Produck';
    try {
      const repoResult = await produck('github:get:/repos/{owner}/{repo}', { path_params: parts });
      const status = Number(repoResult?.status);
      if (isRateLimit(status, repoResult?.body)) {
        repo = await githubDirect(parts);
        githubSource = 'Direct GitHub fallback (Produck rate limit)';
      } else {
        repo = unwrap(repoResult).body;
      }
    } catch (error) {
      if (isRateLimit(error.upstreamStatus || error.status, error.body)) {
        try { repo = await githubDirect(parts); githubSource = 'Direct GitHub fallback (Produck rate limit)'; }
        catch (directError) {
          if (directError.name === 'AbortError') return send(res, 504, { error: 'GitHub timed out through both Produck and the direct fallback.' });
          if (directError.status === 404) return send(res, 404, { error: 'Repository not found on GitHub.' });
          return send(res, 502, { error: `GitHub failed through Produck and direct fallback: ${directError.message}` });
        }
      } else if (error.status === 401) return send(res, 502, { error: 'Produck rejected the API key. Check PRODUCK_API_KEY and try again.' });
      else if (error.status === 403 && error.upstreamStatus !== 403) return send(res, 502, { error: 'Produck denied the GitHub route. GitHub data could not be checked.' });
      else if (error.upstreamStatus === 404 || error.status === 404) return send(res, 404, { error: 'Repository not found. Check its GitHub URL and visibility.' });
      else if (error.name === 'AbortError') return send(res, 504, { error: 'GitHub request through Produck timed out.' });
      else return send(res, 502, { error: error.message || 'GitHub request failed.' });
    }
    if (repo && (repo.error || repo.message) && !Number.isFinite(repo.stargazers_count)) {
      const message = String(repo.message || repo.error);
      if (/connect|auth|credential/i.test(message)) return send(res, 502, { error: 'GitHub needs connecting in Produck. GitHub data could not be checked.' });
      if (/not found|404/i.test(message)) return send(res, 404, { error: 'Repository not found. Check its GitHub URL and visibility.' });
    }
    if (!repo || typeof repo.stargazers_count !== 'number') throw new Error('GitHub returned an unexpected repository response.');
    const repoSummary = { name: repo.full_name, stars: repo.stargazers_count, pushedAt: repo.pushed_at, githubSource };
    let security;
    try {
      security = unwrap(await produck('osv:post:/v1/query', { body: { package: { ecosystem: 'npm', name }, version } }));
    } catch (error) {
      return send(res, 200, { repo: repoSummary, securityError: 'Could not check security issues right now.' });
    }
    if (security.truncated) return send(res, 200, { repo: repoSummary, securityError: 'Could not check security issues completely because the OSV response was truncated.' });
    const vulnerabilities = security.body?.vulns ?? [];
    if (!Array.isArray(vulnerabilities)) throw new Error('OSV returned an unexpected response; could not check.');
    return send(res, 200, { repo: repoSummary, vulnerabilities });
  } catch (error) {
    if (error.name === 'AbortError') return send(res, 504, { error: 'Request timed out. Please try again.' });
    if (error instanceof SyntaxError) return send(res, 400, { error: 'Please submit a valid request.' });
    if (error.status === 401) return send(res, 502, { error: 'Produck rejected the API key. Check PRODUCK_API_KEY and try again.' });
    if (error.upstreamStatus === 404 || error.status === 404) return send(res, 404, { error: 'Repository not found. Check its GitHub URL and visibility.' });
    return send(res, 502, { error: error.message || 'Produck request failed.' });
  }
});

server.listen(PORT, () => console.log(`Library Checker is running at http://localhost:${PORT}`));
