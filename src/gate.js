// The ethics gate for the catalog (flisk-sh/connectors ADR 0174). A person looks at each game before its pull request is merged. This leaves
// out a game whose site or GitHub account was blocked after that, on any Flisk site: the list is connectors.flisk.si/ethics/rules.json.
// `ethics-rules.json` is a copy for when it cannot be read. The check, `ethics.js`, comes from flisk-sh/gel: never edit it here.
import COPY from './ethics-rules.json';
import { judge, loadRules } from './ethics.js';

export const allowed = (games, rules = COPY) => games.filter((g) => judge(g.url, rules) !== 'blocked');

/** catalog.json as it is, or without the games that are blocked now. */
export async function catalogAnswer(req, env, deps = {}) {
  const rules = await loadRules(deps.fetch ?? ((...args) => fetch(...args)), COPY);
  if (!rules.blocked.domains.length && !rules.blocked.github.length) return env.ASSETS.fetch(req);
  const file = await env.ASSETS.fetch(new Request(req.url)); // the whole file, also when the browser has a copy
  if (!file.ok) return file;
  const headers = new Headers(file.headers);
  for (const name of ['etag', 'content-length', 'last-modified']) headers.delete(name); // they are about the whole file
  return new Response(req.method === 'HEAD' ? null : JSON.stringify(allowed(await file.json(), rules)), { headers });
}
