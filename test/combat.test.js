// Test del motore della Counter Matrix: regole di danno di AoE4 e scontro a parità di risorse.
// Unità sintetiche con numeri facili da verificare a mano. Esegui con: npm test

const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../renderer/app/combat');

// unità nel formato di aoe4world.units() v2
const unit = (id, { classes = [], display = '', hp = 100, cost = 100, armor = {}, speed = 1.25, weapon = {}, age = 2, civs = ['en'], unique = false } = {}) => ({
  id,
  name: id,
  unique,
  civs,
  minAge: age,
  classes: ['military', 'land_military', ...classes],
  display: [display],
  variations: [
    {
      age,
      civs,
      unique,
      cost,
      hp,
      speed,
      armor,
      classes: ['military', 'land_military', ...classes],
      weapons: [{ type: 'melee', damage: 10, interval: 1, burst: 1, range: 0.3, bonus: [], ...weapon }],
    },
  ],
});

const spear = unit('spear', { classes: ['infantry', 'infantry_light', 'melee'], display: 'Light Melee Infantry', hp: 100, cost: 80, weapon: { damage: 8, interval: 2, bonus: [{ groups: [['cavalry']], value: 20 }] } });
const knight = unit('knight', { classes: ['cavalry', 'heavy', 'melee'], hp: 200, cost: 240, armor: { melee: 4, ranged: 4 }, speed: 1.6, weapon: { damage: 24, interval: 1.5 } });
const archer = unit('archer', { classes: ['infantry', 'infantry_light', 'ranged'], hp: 70, cost: 80, weapon: { type: 'ranged', damage: 6, interval: 1.6, range: 5, bonus: [{ groups: [['light', 'melee', 'infantry']], value: 6 }] } });
const ship = { ...unit('ship', { classes: ['naval_unit', 'ship'] }) };
const villager = unit('villager', { classes: ['worker'] });
const ram = unit('ram', { classes: ['siege'] });
const priest = { ...unit('priest'), variations: [{ ...unit('priest').variations[0], weapons: [] }] };

const P = (units, opts) => C.pool(units, opts);
const get = (pool, id) => pool.find((u) => u.id === id);

test('etichette: le parti delle classi composte aggiungono solo etichette che non esistono da sole', () => {
  const standalone = new Set(['infantry', 'melee', 'siege', 'military', 'land', 'cavalry']);
  const t = C.tags(['infantry', 'infantry_light', 'war_elephant', 'find_non_siege_land_military', 'archer_incendiary_age_3'], 'Light Melee Infantry', standalone);
  for (const x of ['infantry_light', 'infantry', 'light', 'war', 'elephant', 'incendiary']) assert.ok(t.includes(x), x);
  // "find_non_siege_land_military" (= militare NON d'assedio) non deve rendere l'unità un bersaglio "siege"
  assert.ok(!t.includes('siege'), 'siege');
  assert.ok(!t.includes('3'), 'i numeri non sono etichette');
});

test('etichette: le classi usate da sole nei dati si ricavano da tutte le unità e varianti', () => {
  const s = C.standaloneClasses([unit('a', { classes: ['siege'] }), unit('b', { classes: ['infantry_light'] })]);
  assert.ok(s.has('siege') && s.has('infantry_light') && !s.has('light'));
});

test('bonus: un\'unità militare normale non riceve i bonus contro l\'assedio', () => {
  const antiSiege = unit('raider', { classes: ['cavalry'], weapon: { damage: 10, bonus: [{ groups: [['siege']], value: 50 }] } });
  const soldier = unit('soldier', { classes: ['infantry', 'find_non_siege_land_military'] });
  const ramUnit = unit('rammer', { classes: ['siege'] });
  const pool = P([antiSiege, soldier, ramUnit]);
  assert.equal(C.attack(get(pool, 'raider'), get(pool, 'soldier')).bonus.total, 0);
});

test('danno per colpo: base + bonus − armatura dello stesso tipo, minimo 1', () => {
  const pool = P([spear, knight, archer]);
  // lancia contro cavaliere: 8 + 20 (bonus cavalleria) − 4 (armatura da mischia) = 24
  assert.equal(C.attack(get(pool, 'spear'), get(pool, 'knight')).hit, 24);
  // arco contro lancia: 6 + 6 (bonus fanteria leggera da mischia, via etichette) − 0 = 12
  assert.equal(C.attack(get(pool, 'archer'), get(pool, 'spear')).hit, 12);
  // arco contro cavaliere: nessun bonus, armatura a distanza 4 → 2
  assert.equal(C.attack(get(pool, 'archer'), get(pool, 'knight')).hit, 2);
  // danno minimo 1
  const weak = unit('weak', { weapon: { damage: 1 } });
  const p2 = P([weak, knight]);
  assert.equal(C.attack(get(p2, 'weak'), get(p2, 'knight')).hit, 1);
});

test('DPS, colpi e tempo per uccidere (con colpi multipli per attacco)', () => {
  const xbow = unit('xbow', { weapon: { type: 'ranged', damage: 10, interval: 2, burst: 2, range: 5 } });
  const dummy = unit('dummy', { hp: 95 });
  const pool = P([xbow, dummy]);
  const a = C.attack(get(pool, 'xbow'), get(pool, 'dummy'));
  assert.equal(a.dps, 10); // 10 × 2 colpi ÷ 2 s
  assert.equal(a.attacks, 5); // 95 hp ÷ 20 per attacco → 5 attacchi
  assert.equal(a.ttk, 10); // 5 × 2 s
});

test('scontro: le lance contrastano la cavalleria e viceversa la cavalleria perde', () => {
  const pool = P([spear, knight, archer]);
  const d = C.duel(get(pool, 'spear'), get(pool, 'knight'));
  assert.ok(d.ratio > 2.5, `ρ = ${d.ratio}`);
  assert.equal(d.verdict.key, 'strong');
  const back = C.duel(get(pool, 'knight'), get(pool, 'spear'));
  assert.ok(back.ratio < 0.4, `ρ = ${back.ratio}`);
});

test('scontro: la gittata dà tiro libero durante l\'avvicinamento', () => {
  const pool = P([spear, archer]);
  const d = C.duel(get(pool, 'archer'), get(pool, 'spear'));
  assert.ok(d.approach.a > 0 && d.approach.b === 0);
  assert.ok(d.approach.lostB > 0);
  assert.ok(d.ratio > 1, `ρ = ${d.ratio}`);
});

test('scontro simmetrico: unità identiche sono in equilibrio', () => {
  const twin = unit('twin', { hp: 120, weapon: { damage: 9 } });
  const pool = P([twin]);
  const d = C.duel(get(pool, 'twin'), get(pool, 'twin'));
  assert.ok(Math.abs(d.ratio - 1) < 1e-9);
  assert.equal(d.verdict.key, 'even');
});

test('costo: a parità di statistiche l\'unità più economica vince (legge quadratica)', () => {
  const cheap = unit('cheap', { cost: 50 });
  const dear = unit('dear', { cost: 100 });
  const pool = P([cheap, dear]);
  assert.ok(Math.abs(C.duel(get(pool, 'cheap'), get(pool, 'dear')).ratio - 4) < 1e-9); // (100/50)² = 4
});

test('pool: solo unità terrestri da combattimento, variante giusta per età e civiltà', () => {
  const feudal = unit('evolving', { age: 2, hp: 100 });
  feudal.variations.push({ ...feudal.variations[0], age: 4, hp: 180, civs: ['en'] });
  feudal.variations.push({ ...feudal.variations[0], age: 3, hp: 140, civs: ['fr'] });
  const pool = P([spear, ship, villager, ram, priest, feudal], { age: 3 });
  assert.deepEqual(pool.map((u) => u.id).sort(), ['evolving', 'spear']);
  assert.equal(get(pool, 'evolving').hp, 140); // età 3: la variante dei Francesi
  assert.equal(get(P([feudal], { age: 3, civ: 'en' }), 'evolving').hp, 100); // gli Inglesi a età 3 hanno ancora quella feudale
  assert.equal(get(P([feudal], { age: 4, civ: 'en' }), 'evolving').hp, 180);
  assert.equal(P([knight], { age: 2, civ: 'fr' }).length, 0); // civiltà che non ha l'unità
});

test('counter: la risposta migliore a una composizione pesa le unità per risorse', () => {
  const pool = P([spear, knight, archer]);
  const res = C.counters([{ unit: get(pool, 'knight'), count: 5 }], pool);
  assert.equal(res[0].unit.id, 'spear');
  assert.ok(res[0].vs[0].weight === 1);
  const mixed = C.counters(
    [
      { unit: get(pool, 'knight'), count: 1 },
      { unit: get(pool, 'spear'), count: 3 },
    ],
    pool
  );
  // il nemico ha 240 risorse in cavalieri e 240 in lance: pesi uguali
  assert.ok(Math.abs(mixed[0].vs[0].weight - 0.5) < 1e-9);
});

test('profilo: media degli scontri contro tutta l\'altra parte, scontri vinti e persi', () => {
  const pool = P([spear, knight, archer]);
  const p = C.profile(get(pool, 'spear'), [get(pool, 'knight'), get(pool, 'archer')]);
  const dk = C.duel(get(pool, 'spear'), get(pool, 'knight'));
  const da = C.duel(get(pool, 'spear'), get(pool, 'archer'));
  assert.ok(Math.abs(p.score - (dk.score + da.score) / 2) < 1e-9);
  assert.equal(p.vs[0].unit.id, 'knight'); // dal migliore al peggiore
  assert.deepEqual(p.best.map((x) => x.unit.id), ['knight']);
  assert.deepEqual(p.worst.map((x) => x.unit.id), ['archer']);
  assert.equal(C.profile(get(pool, 'spear'), []), null);
});

test('descrizione di AoE4 World: riassunto, pregi, difetti e counter', () => {
  const d = C.describe('Fast raider.\n+ High damage\n- Fragile\n- Countered by Spearmen, Horsemen and Springald');
  assert.equal(d.summary, 'Fast raider.');
  assert.deepEqual(d.plus, ['High damage']);
  assert.deepEqual(d.minus, ['Fragile']);
  assert.deepEqual(d.counteredBy, ['Spearmen', 'Horsemen', 'Springald']);
});
