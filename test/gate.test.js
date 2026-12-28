// A game that is blocked for all of Flisk leaves the catalog without a deploy (src/gate.js).
import { beforeEach, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import RULES from '../src/ethics-rules.json';
import { forgetRules } from '../src/ethics.js';
import { allowed } from '../src/gate.js';
import { handle } from '../src/index.js';

const text = readFileSync(new URL('../public/catalog.json', import.meta.url), 'utf8');
const games = JSON.parse(text);
const env = { ASSETS: { fetch: async () => new Response(text, { headers: { 'content-type': 'application/json', etag: '"a"' } }) } };
const ask = (blocked, init) => handle(new Request('https://games.flisk.si/catalog.json', init), env, { fetch: async () => { if (!blocked) throw new Error('down'); return Response.json({ ...RULES, blocked: { ...RULES.blocked, ...blocked } }); } });
beforeEach(forgetRules);

test('nothing in the catalog is blocked', () => expect(allowed(games)).toEqual(games));

test('the file goes out as it is when nothing is blocked, and when the list cannot be read', async () => {
  for (const blocked of [{}, null]) {
    forgetRules();
    const r = await ask(blocked);
    expect([r.headers.get('etag'), await r.text()]).toEqual(['"a"', text]);
  }
});

test('a blocked site and a blocked GitHub account take their games out', async () => {
  const pond = games.find((g) => g.id === 'koi-pond'), other = games.find((g) => !new URL(g.url).host.endsWith('.github.io'));
  const host = new URL(other.url).host;
  const r = await ask({ domains: [host], github: [new URL(pond.url).host.split('.')[0]] });
  const left = await r.json();
  expect(r.headers.get('etag')).toBe(null);
  expect(r.headers.get('content-type')).toBe('application/json');
  expect(left.length).toBeGreaterThan(0);
  expect(left.filter((g) => g.id === 'koi-pond' || new URL(g.url).host === host)).toEqual([]);
  forgetRules();
  expect(await (await ask({ domains: [host] }, { method: 'HEAD' })).text()).toBe('');
});
