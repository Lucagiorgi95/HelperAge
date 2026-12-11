// Test del motore del Team Builder: sinergia delle coppie, ruoli, indice di squadra, suggerimenti e completamento.
// Dati sintetici con numeri facili da verificare. Esegui con: npm test

const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../renderer/app/teams');

const CIVS = [
  { id: 'a', api: 'civ_a', name: 'A' },
  { id: 'b', api: 'civ_b', name: 'B' },
  { id: 'c', api: 'civ_c', name: 'C' },
  { id: 'd', api: 'civ_d', name: 'D' },
];
// tante partite: il "ritiro verso il 50%" diventa trascurabile e i conti tornano quasi esatti
const BIG = 1e7;
const stat = (wr) => ({ wins: (wr / 100) * BIG, games: BIG });
const civStats = (m) => ({ civs: Object.fromEntries(Object.entries(m).map(([api, wr]) => [api, stat(wr)])) });
const pair = (x, y, wr, games = BIG) => [[x, y].sort().join('|'), { wins: (wr / 100) * games, games }];

const data = {
  civ2v2: civStats({ civ_a: 52, civ_b: 48, civ_c: 50, civ_d: 50 }),
  civFmt: civStats({ civ_a: 54, civ_b: 46, civ_c: 50, civ_d: 50 }),
  duos: {
    pairs: Object.fromEntries([
      pair('civ_a', 'civ_b', 58), // atteso 50 → sinergia +8
      pair('civ_a', 'civ_c', 49), // atteso 51 → −2
      pair('civ_b', 'civ_c', 49), // atteso 49 → 0
      pair('civ_c', 'civ_d', 60, 150), // atteso 50 → +10 grezza, ma 150 partite: attenuata
    ]),
  },
  ages: {
    civs: {
      // forte nelle partite brevi: buon fianco
      civ_a: [
        { from: 5, to: 9, games: 1000, wr: 60 },
        { from: 30, to: 34, games: 1000, wr: 40 },
      ],
      // forte nelle partite lunghe: buona tasca
      civ_b: [
        { from: 5, to: 9, games: 1000, wr: 40 },
        { from: 30, to: 34, games: 1000, wr: 60 },
      ],
    },
  },
};

const near = (x, y, eps = 0.05) => assert.ok(Math.abs(x - y) < eps, `${x} ≈ ${y}`);

test('sinergia: win rate della coppia meno la media dei win rate 2v2 delle due civiltà', () => {
  const m = T.model(CIVS, data);
  near(m.duo('a', 'b').synergy, 8);
  near(m.duo('a', 'c').synergy, -2);
  near(m.duo('b', 'c').synergy, 0);
  // l'ordine della coppia non conta
  assert.equal(m.duo('b', 'a').synergy, m.duo('a', 'b').synergy);
});

test('sinergia: con poche partite conta meno, senza dati vale zero', () => {
  const m = T.model(CIVS, data);
  const cd = m.duo('c', 'd');
  assert.ok(cd.raw > 5 && cd.synergy < cd.raw / 1.5, `grezza ${cd.raw}, attenuata ${cd.synergy}`);
  assert.equal(m.duo('a', 'd').games, 0);
  assert.equal(m.duo('a', 'd').synergy, 0);
});

test('ruoli: fianco = partite brevi, tasca = partite lunghe, rispetto alla media della civiltà', () => {
  const m = T.model(CIVS, data);
  assert.ok(m.roleFit('a', 'flank') > 5 && m.roleFit('a', 'pocket') < -5);
  assert.ok(m.roleFit('b', 'pocket') > 5 && m.roleFit('b', 'flank') < -5);
  assert.equal(m.roleFit('c', 'flank'), 0); // nessun dato per durata: ruolo neutro
});

test('indice di squadra: forza media + sinergia media; il ruolo è una stima a parte', () => {
  const m = T.model(CIVS, data);
  const t = m.team([
    { civ: 'a', role: 'flank' },
    { civ: 'b', role: 'pocket' },
  ]);
  near(t.strength, 50); // (54 + 46) / 2
  near(t.synergy, 8);
  near(t.index, 50 + 8);
  near(t.role, (m.roleFit('a', 'flank') + m.roleFit('b', 'pocket')) / 2);
  // ruoli invertiti: stesso indice (solo dati misurati), ruolo stimato peggiore
  const swapped = m.team([
    { civ: 'b', role: 'flank' },
    { civ: 'a', role: 'pocket' },
  ]);
  near(swapped.index, t.index);
  assert.ok(swapped.role < t.role);
});

test('squadra a tre: la sinergia è la media di tutte le coppie', () => {
  const m = T.model(CIVS, data);
  const t = m.team([
    { civ: 'a', role: 'flank' },
    { civ: 'b', role: 'pocket' },
    { civ: 'c', role: 'flank' },
  ]);
  assert.equal(t.pairs.length, 3);
  near(t.synergy, (8 - 2 + 0) / 3);
});

test('suggerimenti: il compagno migliore per A in tasca è B', () => {
  const m = T.model(CIVS, data);
  const s = m.suggest(
    [
      { civ: 'a', role: 'flank' },
      { civ: null, role: 'pocket' },
    ],
    1
  );
  assert.equal(s[0].civ.id, 'b');
  assert.ok(s[0].team.index >= s[1].team.index);
});

test('completamento: riempie gli slot liberi con civiltà diverse e la combinazione migliore, disposte per ruolo', () => {
  const m = T.model(CIVS, data);
  const full = m.complete([
    { civ: null, role: 'flank' },
    { civ: null, role: 'pocket' },
  ]);
  assert.deepEqual(
    full.map((s) => s.civ),
    ['a', 'b']
  );
  // gli slot già scelti non cambiano
  const kept = m.complete([
    { civ: 'c', role: 'flank' },
    { civ: null, role: 'pocket' },
  ]);
  assert.equal(kept[0].civ, 'c');
  assert.notEqual(kept[1].civ, 'c');
});

test('migliori duo: ordinati per sinergia, con un minimo di partite', () => {
  const m = T.model(CIVS, data);
  const list = m.bestDuos({ minGames: 1000 });
  assert.deepEqual(
    list.map((d) => [d.a, d.b].sort().join('')),
    ['ab', 'bc', 'ac']
  );
  assert.ok(m.bestDuos({ minGames: 1000, withCiv: 'c' }).every((d) => d.a === 'c' || d.b === 'c'));
});

test('formati: ruoli per posizione in 2v2, 3v3 e 4v4', () => {
  assert.deepEqual(T.FORMATS.rm_2v2.roles, ['flank', 'pocket']);
  assert.deepEqual(T.FORMATS.rm_3v3.roles, ['flank', 'pocket', 'flank']);
  assert.deepEqual(T.FORMATS.rm_4v4.roles, ['flank', 'pocket', 'pocket', 'flank']);
});

test('completamento: le stesse civiltà, disposte secondo il ruolo stimato', () => {
  const m = T.model(CIVS, data);
  const full = m.complete([
    { civ: null, role: 'pocket' },
    { civ: null, role: 'flank' },
  ]);
  // a rende nelle partite brevi (fianco), b in quelle lunghe (tasca)
  assert.deepEqual(
    full.map((s) => s.civ),
    ['b', 'a']
  );
});
