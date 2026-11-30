// Test della mappa interattiva (scheda Mappe): calcolo dei totali, validazione dei dati e generatore
// della disposizione tipica. Esegui con: npm test   (node:test, integrato in Node, nessuna dipendenza)

const test = require('node:test');
const assert = require('node:assert/strict');

const R = require('../renderer/app/mapguide/resources');
const { validate } = require('../renderer/app/mapguide/schema');
const { compute } = require('../renderer/app/mapguide/inventory');
const P = require('../renderer/app/mapguide/profiles');
const L = require('../renderer/app/mapguide/layout');
const FilterBar = require('../renderer/app/mapguide/FilterBar');

const FORMATS = Object.keys(R.FORMATS);
const MAPS = [...Object.keys(P.PROFILES), 'Mappa Sconosciuta'];

// Dataset minimo valido, da cui i test partono per costruire casi
const base = () => ({
  schema: 2,
  map: 'test-map',
  format: '1v1',
  name: 'Prova',
  type: 'open',
  biome: 'temperate',
  description: 'Descrizione',
  estimated: true,
  players: [
    { team: 1, color: 'blue', x: 0.2, y: 0.8 },
    { team: 2, color: 'red', x: 0.8, y: 0.2 },
  ],
  resources: [],
  terrain: [],
});

// Ricalcolo indipendente dei totali, direttamente dalle costanti
function expectedTotals(data) {
  const t = { gold: 0, stone: 0, wood: 0, food: 0 };
  for (const r of data.resources) {
    if (r.type === 'gold' || r.type === 'stone') t[r.type] += R.MINE_AMOUNT[r.type][r.size];
    else if (r.type === 'wood') t.wood += r.count * R.WOOD_PER_TREE;
    else if (r.type === 'food') t.food += r.count * R.FOOD_AMOUNT[r.kind];
  }
  return t;
}

// ---------------------------------------------------------------------------
// Totali
// ---------------------------------------------------------------------------

test('totali: conteggi × quantità per unità dalle costanti', () => {
  const d = base();
  d.resources = [
    { type: 'gold', size: 'normal', x: 0.1, y: 0.1 },
    { type: 'gold', size: 'normal', x: 0.2, y: 0.1 },
    { type: 'gold', size: 'small', x: 0.3, y: 0.1 },
    { type: 'stone', size: 'small', x: 0.4, y: 0.1 },
    { type: 'wood', count: 10, x: 0.5, y: 0.5 },
    { type: 'wood', count: 5, x: 0.6, y: 0.5 },
    { type: 'food', kind: 'sheep', count: 4, x: 0.5, y: 0.6 },
    { type: 'food', kind: 'fish', count: 3, x: 0.5, y: 0.65 },
    { type: 'food', kind: 'boar', count: 1, x: 0.5, y: 0.7 },
    { type: 'relic', x: 0.5, y: 0.8 },
  ];
  const inv = compute(d);
  assert.equal(inv.totals.gold, 2 * R.MINE_AMOUNT.gold.normal + R.MINE_AMOUNT.gold.small);
  assert.equal(inv.totals.stone, R.MINE_AMOUNT.stone.small);
  assert.equal(inv.totals.wood, 15 * R.WOOD_PER_TREE);
  assert.equal(inv.totals.food, 4 * R.FOOD_AMOUNT.sheep + 3 * R.FOOD_AMOUNT.fish + R.FOOD_AMOUNT.boar);
  assert.deepEqual(inv.objectives, { relic: 1, trade: 0, sacred: 0 });
  const normalGold = inv.mines.rows.find((r) => r.key === 'normal_gold');
  assert.deepEqual([normalGold.count, normalGold.total], [2, 2 * R.MINE_AMOUNT.gold.normal]);
  assert.deepEqual(inv.wood.rows[0], { key: 'trees', count: 15, groups: 2, unit: R.WOOD_PER_TREE, total: 15 * R.WOOD_PER_TREE });
});

test('totali: mappa vuota = zero, senza righe', () => {
  const inv = compute(base());
  assert.deepEqual(inv.totals, { gold: 0, stone: 0, wood: 0, food: 0 });
  assert.equal(inv.mines.rows.length + inv.wood.rows.length + inv.food.rows.length, 0);
});

test('totali: cambiare una costante cambia il totale (nessun valore scritto nei dati)', () => {
  const d = base();
  d.resources = [{ type: 'wood', count: 3, x: 0.5, y: 0.5 }];
  const before = R.WOOD_PER_TREE;
  try {
    R.WOOD_PER_TREE = 1000;
    assert.equal(compute(d).totals.wood, 3000);
  } finally {
    R.WOOD_PER_TREE = before;
  }
});

test('totali corretti su ogni mappa e formato generati', () => {
  for (const name of MAPS)
    for (const f of FORMATS) {
      const d = L.generate(name, f);
      assert.deepEqual(compute(d).totals, expectedTotals(d), `${name} ${f}`);
    }
});

// ---------------------------------------------------------------------------
// Generatore della disposizione tipica
// ---------------------------------------------------------------------------

test('generatore: ogni mappa del pool in ogni formato produce dati validi', () => {
  for (const name of MAPS)
    for (const f of FORMATS) {
      const v = validate(L.generate(name, f));
      assert.equal(v.ok, true, `${name} ${f}: ${v.errors.join('; ')}`);
    }
});

test('generatore: numero di giocatori e squadre giusti per il formato', () => {
  for (const f of FORMATS) {
    const d = L.generate('Dry Arabia', f);
    assert.equal(d.players.length, R.FORMATS[f]);
    assert.equal(d.players.filter((p) => p.team === 1).length, R.FORMATS[f] / 2);
    assert.equal(d.format, f);
    assert.equal(d.estimated, true);
  }
});

test('generatore: deterministico (stessa mappa e formato = stessi dati)', () => {
  for (const name of MAPS) assert.deepEqual(L.generate(name, '2v2'), L.generate(name, '2v2'), name);
});

test('generatore: disposizione speculare, nessuna squadra avvantaggiata', () => {
  const key = (r) => `${r.type}|${r.kind || ''}|${r.size || ''}|${r.count || ''}`;
  const round = (v) => Math.round(v * 1000) / 1000;
  for (const name of MAPS)
    for (const f of FORMATS) {
      const d = L.generate(name, f);
      const at = new Set(d.resources.map((r) => `${key(r)}@${r.x},${r.y}`));
      for (const r of d.resources) assert.ok(at.has(`${key(r)}@${round(1 - r.x)},${round(1 - r.y)}`), `${name} ${f}: manca lo speculare di ${JSON.stringify(r)}`);
      for (const p of d.players.filter((x) => x.team === 1))
        assert.ok(d.players.some((q) => q.team === 2 && q.x === round(1 - p.x) && q.y === round(1 - p.y)), `${name} ${f}: base speculare`);
    }
});

test('generatore: caratteristiche tipiche delle mappe', () => {
  const kinds = (n) => new Set(L.generate(n, '1v1').terrain.map((t) => t.kind));
  assert.ok(kinds('Relic River').has('river'));
  assert.ok(kinds('Archipelago').has('land') && kinds('Archipelago').has('water'));
  assert.ok(kinds('King of the Hill').has('hill'));
  assert.ok(kinds('Golden Pit').has('cliff'));
  assert.equal(kinds('Dry Arabia').size, 0);
  // Golden Pit ha più oro di Dry Arabia; Relic River più reliquie; le mappe d'acqua hanno pesci
  assert.ok(compute(L.generate('Golden Pit', '1v1')).totals.gold > compute(L.generate('Dry Arabia', '1v1')).totals.gold);
  assert.ok(compute(L.generate('Relic River', '1v1')).objectives.relic > compute(L.generate('Dry Arabia', '1v1')).objectives.relic);
  assert.ok(compute(L.generate('Archipelago', '1v1')).food.rows.some((r) => r.kind === 'fish'));
});

test('generatore: le risorse di terra non finiscono in acqua aperta', () => {
  for (const name of ['Archipelago', 'Baltic', 'Continental', 'Sunkenlands', 'Danube River'])
    for (const f of FORMATS) {
      const d = L.generate(name, f);
      const seas = d.terrain.filter((t) => t.kind === 'water');
      const lands = d.terrain.filter((t) => t.kind === 'land');
      const inside = (p, t) => {
        const a = ((t.angle || 0) * Math.PI) / 180;
        const dx = p.x - t.x;
        const dy = p.y - t.y;
        const u = dx * Math.cos(a) + dy * Math.sin(a);
        const v = -dx * Math.sin(a) + dy * Math.cos(a);
        return (u * u) / (t.rx * t.rx) + (v * v) / (t.ry * t.ry) <= 1;
      };
      const wet = (p) => !lands.some((t) => inside(p, t)) && seas.some((t) => inside(p, t));
      const drowned = d.resources.filter((r) => r.kind !== 'fish' && wet(r));
      assert.deepEqual(drowned, [], `${name} ${f}`);
    }
});

test('generatore: ogni mappa ha punti commerciali, reliquie e siti sacri in ogni formato', () => {
  for (const name of MAPS)
    for (const f of FORMATS) {
      const o = compute(L.generate(name, f)).objectives;
      assert.ok(o.trade >= 2 && o.relic >= 2 && o.sacred >= 1, `${name} ${f}: ${JSON.stringify(o)}`);
    }
});

test('profili: una mappa sconosciuta usa il profilo generico', () => {
  assert.equal(P.has('Mappa Sconosciuta'), false);
  assert.equal(P.get('Mappa Sconosciuta'), P.DEFAULT);
  assert.equal(P.get('DRY ARABIA'), P.PROFILES['dry arabia']); // il nome non distingue maiuscole
});

// ---------------------------------------------------------------------------
// Filtri
// ---------------------------------------------------------------------------

test('filtri: "Tutto" e "Tutto il cibo" accendono o spengono il gruppo', () => {
  const all = new Set(R.CATEGORIES);
  const none = FilterBar.toggle(all, 'all');
  assert.equal(none.size, 0);
  assert.deepEqual([...FilterBar.toggle(none, 'allFood')].sort(), [...R.FOOD_KINDS].sort());
  const noGold = FilterBar.toggle(all, 'gold');
  assert.equal(noGold.has('gold'), false);
  assert.equal(FilterBar.toggle(noGold, 'all').size, R.CATEGORIES.length); // non tutto acceso → accende tutto
});

// ---------------------------------------------------------------------------
// Validazione
// ---------------------------------------------------------------------------

test('validazione: il dataset minimo è valido', () => {
  const v = validate(base());
  assert.equal(v.ok, true, v.errors.join('\n'));
});

const invalid = [
  ['schema sbagliato', (d) => (d.schema = 1), /schema/],
  ['slug non valido', (d) => (d.map = 'Dry Arabia'), /map/],
  ['formato sconosciuto', (d) => (d.format = '5v5'), /format/],
  ['manca "estimated"', (d) => delete d.estimated, /estimated/],
  ['coordinate fuori dal quadrato', (d) => d.resources.push({ type: 'relic', x: 1.2, y: 0.5 }), /x e y/],
  ['tipo di risorsa sconosciuto', (d) => d.resources.push({ type: 'fish', x: 0.5, y: 0.5 }), /type/],
  ['miniera senza taglia', (d) => d.resources.push({ type: 'gold', x: 0.5, y: 0.5 }), /size/],
  ['alberi senza conteggio', (d) => d.resources.push({ type: 'wood', x: 0.5, y: 0.5 }), /count/],
  ['cibo con tipo sconosciuto', (d) => d.resources.push({ type: 'food', kind: 'whale', count: 3, x: 0.5, y: 0.5 }), /kind/],
  ['quantità scritta a mano', (d) => d.resources.push({ type: 'gold', size: 'normal', amount: 4000, x: 0.5, y: 0.5 }), /amount/],
  ['totale scritto nel dataset', (d) => (d.totals = { gold: 1 }), /totals/],
  ['giocatori non adatti al formato', (d) => (d.format = '2v2'), /4 giocatori/],
  ['colore ripetuto', (d) => (d.players[1].color = 'blue'), /usato due volte/],
  ['squadre sbilanciate', (d) => (d.players[1].team = 1), /squadre/],
  ['nome vuoto', (d) => (d.name = ' '), /name/],
  ['bioma sconosciuto', (d) => (d.biome = 'lava'), /biome/],
  ['terreno sconosciuto', (d) => d.terrain.push({ kind: 'lava', x: 0.5, y: 0.5, rx: 0.1, ry: 0.1 }), /kind/],
  ['fiume con un solo punto', (d) => d.terrain.push({ kind: 'river', points: [[0, 0]], width: 0.05 }), /almeno 2 punti/],
  ['fiume senza larghezza', (d) => d.terrain.push({ kind: 'river', points: [[0, 0], [1, 1]] }), /width/],
  ['collina senza raggio', (d) => d.terrain.push({ kind: 'hill', x: 0.5, y: 0.5 }), /raggi/],
];

for (const [label, mutate, expected] of invalid) {
  test(`validazione rifiuta: ${label}`, () => {
    const d = base();
    mutate(d);
    const v = validate(d);
    assert.equal(v.ok, false);
    assert.match(v.errors.join('\n'), expected);
  });
}
