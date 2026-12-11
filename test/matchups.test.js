// Matchup Galaxy: fasce dai win rate reali e piano costruito solo da dati (renderer/app/matchups.js)
const test = require('node:test');
const assert = require('node:assert');
const Matchups = require('../renderer/app/matchups');

const eng = Matchups.byId.english;
const fra = Matchups.byId.french;
const mon = Matchups.byId.mongols;

const PH = [
  { key: 'feudal', label: 'Feudale', hint: 'partite sotto i 15 minuti', from: 0, to: 14 },
  { key: 'castle', label: 'Castelli', hint: 'partite da 15 a 29 minuti', from: 15, to: 29 },
  { key: 'imperial', label: 'Imperiale', hint: 'partite da 30 minuti in su', from: 30, to: Infinity },
];
const phases = (me, them) => PH.map((p, i) => ({ ...p, me: me[i] === null ? null : { wr: me[i] }, them: them[i] === null ? null : { wr: them[i] } }));

test('ogni civiltà ha id API, codice dati e sigla; findCiv riconosce nomi e alias', () => {
  for (const c of Matchups.CIVS) {
    assert.ok(c.api && c.code && c.abbr, c.id);
    assert.strictEqual(c.t, undefined, 'niente più profili stimati');
  }
  assert.strictEqual(Matchups.findCiv('Inglesi – Feudale veloce')?.id, 'english');
  assert.strictEqual(Matchups.findCiv("Jeanne d'Arc")?.id, 'jeanne');
});

test('galaxy: fasce dai win rate reali, senza dati il matchup è neutro', () => {
  const stats = { pairs: { 'english>french': [700, 1000, 1500], 'english>mongols': [380, 1000, 1200] } };
  const list = Matchups.galaxy('english', stats);
  const byCiv = Object.fromEntries(list.map((r) => [r.civ.id, r]));
  assert.strictEqual(byCiv.french.tier, 0); // ~68%: favorevole
  assert.strictEqual(byCiv.french.source, 'data');
  assert.strictEqual(byCiv.mongols.tier, 3); // ~38%: molto difficile
  assert.strictEqual(byCiv.rus.source, 'none');
  assert.strictEqual(byCiv.rus.tier, 1);
  assert.strictEqual(byCiv.english.mirror, true);
  assert.strictEqual(list[0].civ.id, 'mongols', 'dal più difficile');
  assert.strictEqual(Matchups.galaxy('english', null).filter((r) => r.source === 'data').length, 0);
});

test('piano: finestra tua e loro dalle fasi, con i numeri citati', () => {
  const p = Matchups.plan(eng, mon, { phases: phases([54, 50, 46], [47, 50, 55]) });
  const doTip = p.tips.find((t) => t.kind === 'do');
  const avoidTip = p.tips.find((t) => t.kind === 'avoid');
  assert.match(doTip.text, /entro 15 minuti/);
  assert.match(doTip.text, /54,0%/);
  assert.match(avoidTip.text, /oltre i 30 minuti/);
  assert.match(avoidTip.text, /55,0%/);
  assert.strictEqual(p.peak.them.key, 'imperial');
  assert.strictEqual(p.peak.me.key, 'feudal');
});

test('piano: fasi equilibrate e durata del matchup', () => {
  const real = { wr: 51, games: 2000, duration: 17 * 60, few: false };
  const p = Matchups.plan(eng, fra, { real, phases: phases([50, 51, 50], [50.5, 50, 49.5]) });
  assert.ok(!p.tips.some((t) => t.kind === 'do' || t.kind === 'avoid'));
  assert.ok(p.tips.some((t) => /rendono in modo simile/.test(t.text)));
  assert.ok(p.tips.some((t) => /durano in media 17 min \(si decidono di solito in castelli\)/.test(t.text)));
});

test('piano: senza dati dice che mancano, non inventa', () => {
  const p = Matchups.plan(eng, fra, { real: null, phases: [] });
  assert.deepStrictEqual(p.tips.map((t) => t.kind), ['info']);
  assert.match(p.tips[0].text, /non ha abbastanza partite/);
  assert.strictEqual(p.peak.them, null);
  const few = Matchups.plan(eng, fra, { real: { wr: 52, games: 40, duration: 0, few: true }, phases: [] });
  assert.ok(few.tips.some((t) => /Solo 40 partite/.test(t.text)));
});

test('piano: mirror', () => {
  const p = Matchups.plan(eng, eng, { phases: phases([52, 50, 48], [52, 50, 48]) });
  assert.strictEqual(p.mirror, true);
  assert.ok(p.tips.every((t) => t.kind === 'info'));
});
