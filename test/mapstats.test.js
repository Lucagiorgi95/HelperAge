// Mappe: calcoli sui dati reali di AoE4 World (renderer/app/mapstats.js)
const test = require('node:test');
const assert = require('node:assert');
const MapStats = require('../renderer/app/mapstats');
const Tiers = require('../renderer/app/tiers');

const CIVS = [
  { id: 'english', name: 'Inglesi', api: 'english' },
  { id: 'french', name: 'Francesi', api: 'french' },
  { id: 'rus', name: 'Rus', api: 'rus' },
];
const civ = (wr, games) => ({ wins: (wr / 100) * games, games });

test('civRows: win rate come nella Tier List, differenza dalla media, quota delle partite', () => {
  const overall = { civs: { english: civ(50, 20000), french: civ(52, 20000), rus: civ(48, 20000) } };
  const map = { civs: { english: civ(56, 3000), french: civ(52, 1000), rus: civ(44, 0), mongols: civ(60, 500) } };
  const rows = MapStats.civRows(map, overall, CIVS);
  // rus senza partite e civiltà sconosciute (mongols non è in CIVS) restano fuori
  assert.deepStrictEqual(rows.map((r) => r.civ.id).sort(), ['english', 'french']);
  const eng = rows.find((r) => r.civ.id === 'english');
  assert.strictEqual(eng.wr, Tiers.shrink(map.civs.english.wins, 3000));
  assert.ok(eng.delta > 5 && eng.delta < 6, `delta ${eng.delta}`);
  assert.strictEqual(eng.share, 75);
  assert.strictEqual(eng.few, false);
  const fr = rows.find((r) => r.civ.id === 'french');
  assert.ok(Math.abs(fr.delta) < 0.1, 'stessa media → differenza ~0');
});

test('civRows: con poche partite la differenza tende a 0, non al 50%', () => {
  const overall = { civs: { english: civ(56, 20000) } };
  const few = MapStats.civRows({ civs: { english: civ(30, 10) } }, overall, CIVS)[0];
  const many = MapStats.civRows({ civs: { english: civ(30, 5000) } }, overall, CIVS)[0];
  assert.ok(few.few);
  assert.ok(few.delta < 0 && few.delta > -6, `delta con 10 partite: ${few.delta}`);
  assert.ok(many.delta < -25, `delta con 5000 partite: ${many.delta}`);
});

test('civRows: senza media della modalità la differenza è null', () => {
  const rows = MapStats.civRows({ civs: { english: civ(55, 1000) } }, null, CIVS);
  assert.strictEqual(rows[0].delta, null);
  assert.strictEqual(rows[0].base, null);
});

test('sortRows: per differenza, win rate o quota; i valori mancanti in fondo', () => {
  const rows = [
    { civ: CIVS[0], wr: 51, delta: null, share: 50 },
    { civ: CIVS[1], wr: 49, delta: 3, share: 20 },
    { civ: CIVS[2], wr: 55, delta: -1, share: 30 },
  ];
  assert.deepStrictEqual(MapStats.sortRows(rows, 'delta').map((r) => r.civ.id), ['french', 'rus', 'english']);
  assert.deepStrictEqual(MapStats.sortRows(rows, 'wr').map((r) => r.civ.id), ['rus', 'english', 'french']);
  assert.deepStrictEqual(MapStats.sortRows(rows, 'share').map((r) => r.civ.id), ['english', 'rus', 'french']);
  assert.deepStrictEqual(MapStats.sortRows(rows, 'boh').map((r) => r.civ.id), ['french', 'rus', 'english']);
  assert.strictEqual(rows[0].civ.id, 'english', "l'elenco originale non cambia");
});

test('civOnMaps: la civiltà sulle mappe, dalla più favorevole; mappe senza dati in fondo', () => {
  const maps = [
    { id: 1, name: 'Dry Arabia' },
    { id: 2, name: 'Gorge' },
    { id: 3, name: 'Lipany' },
    { id: 4, name: 'Altai' },
  ];
  const overall = { civs: { english: civ(50, 20000) } };
  const stats = {
    1: { civs: { english: civ(47, 4000) } },
    2: { civs: { english: civ(54, 4000) } },
    3: { civs: { french: civ(60, 4000) } },
  };
  const rows = MapStats.civOnMaps('english', maps, stats, overall);
  assert.deepStrictEqual(rows.map((r) => r.map.id), [2, 1, 3, 4]);
  assert.ok(rows[0].delta > 3);
  assert.ok(rows[1].delta < -2);
  assert.strictEqual(rows[2].wr, null);
  assert.strictEqual(rows[3].games, 0);
});

test('civOnMaps: senza media ordina per win rate', () => {
  const maps = [{ id: 1 }, { id: 2 }];
  const stats = { 1: { civs: { english: civ(45, 4000) } }, 2: { civs: { english: civ(52, 4000) } } };
  const rows = MapStats.civOnMaps('english', maps, stats, undefined);
  assert.deepStrictEqual(rows.map((r) => r.map.id), [2, 1]);
  assert.strictEqual(rows[0].delta, null);
});

test('durationVsPool: differenza dalla media delle mappe con durata nota', () => {
  const maps = [{ duration: 1200 }, { duration: 1500 }, { duration: 0 }, { duration: 1800 }];
  assert.deepStrictEqual(MapStats.durationVsPool({ duration: 1800 }, maps), { avg: 1500, diff: 300 });
  assert.strictEqual(MapStats.durationVsPool({ duration: 0 }, maps), null);
  assert.strictEqual(MapStats.durationVsPool({ duration: 1200 }, [{ duration: 1200 }]), null);
});
