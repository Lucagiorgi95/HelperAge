// Client di AoE4 World: matchup 1v1 e cache comune, con la rete simulata (nessuna richiesta vera).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Aoe4World } = require('../src/aoe4world');

const dirs = [];
test.after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

function client(responses) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hage-aoe4w-'));
  dirs.push(dir);
  const c = new Aoe4World(path.join(dir, 'cache.json'), 'HelperAGE-test');
  c.calls = [];
  c.request = async (url) => {
    c.calls.push(url);
    const r = responses.shift();
    if (r instanceof Error) throw r;
    return r;
  };
  return c;
}

const DATA = {
  patch: '12.1',
  data: [
    { civilization: 'english', other_civilization: 'french', games_count: 200, win_count: 110, duration_median: 1500.4 },
    { civilization: 'french', other_civilization: 'english', games_count: 200, win_count: 90, duration_median: 1500.4 },
    { civilization: 'english', other_civilization: 'english', games_count: 50, win_count: 25 }, // mirror: ignorato
    { civilization: 'english', other_civilization: 'mongols', games_count: 0, win_count: 0 }, // senza partite: ignorato
  ],
};

test('matchup: coppie [vittorie, partite, durata], niente mirror né coppie vuote, lega nella richiesta', async () => {
  const c = client([DATA]);
  const r = await c.matchups('gold');
  assert.deepEqual(r.pairs, { 'english>french': [110, 200, 1500], 'french>english': [90, 200, 1500] });
  assert.deepEqual(r.civs, ['english', 'french']);
  assert.equal(r.rankLevel, 'gold');
  assert.equal(r.patch, '12.1');
  assert.match(c.calls[0], /\/stats\/rm_solo\/matchups\?rank_level=gold$/);
});

test('matchup: dalla cache entro 24 ore, una lega sconosciuta vale "tutte"', async () => {
  const c = client([DATA]);
  await c.matchups('');
  const again = await c.matchups('lega-inventata');
  assert.equal(c.calls.length, 1);
  assert.equal(again.rankLevel, '');
  assert.ok(again.fetchedAt);
});

test('matchup: senza rete restituisce la copia salvata con l’errore, e la lega anche senza copia', async () => {
  const c = client([DATA, new Error('offline'), new Error('offline')]);
  await c.matchups('');
  c.cache['matchups:'].fetchedAt -= 25 * 60 * 60 * 1000; // scaduta
  const stale = await c.matchups('');
  assert.match(stale.error, /offline/);
  assert.ok(stale.pairs['english>french']);
  const none = await c.matchups('platinum');
  assert.equal(none.rankLevel, 'platinum');
  assert.match(none.error, /offline/);
});
