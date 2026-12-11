const test = require('node:test');
const assert = require('node:assert');
const Coach = require('../src/coach');
const { defaultSettings } = require('../src/defaults');

function setup() {
  const c = new Coach();
  c.configure(defaultSettings);
  c.setBuild({ id: 'x', villagerGoal: 100, steps: [{ trigger: 'manual', value: '', text: 'a' }] });
  c.setActive(true, 0);
  const alerts = [];
  c.on('alert', (a) => a.id === 'villagers' && alerts.push(a));
  return { c, alerts };
}

// letture ogni secondo con il conteggio dei villager dato da vill(t)
function run(c, from, to, vill) {
  for (let t = from; t <= to; t++) c.update({ villagers: vill(t) }, t * 1000);
}

test('avviso villager: non si ripete prima che il villager in coda esca', () => {
  const { c, alerts } = setup();
  const s = defaultSettings.alerts.villagerProduction.seconds;
  // conteggio fermo a 10: primo avviso dopo s secondi
  run(c, 0, s + 1, () => 10);
  assert.strictEqual(alerts.length, 1);
  // il giocatore mette in coda subito: il villager esce 20 s dopo → nessuna ripetizione nel frattempo
  run(c, s + 2, s + 21, () => 10);
  assert.strictEqual(alerts.length, 1);
  run(c, s + 22, s + 30, () => 11);
  assert.strictEqual(alerts.length, 1);
  assert.strictEqual(c.alerts.has('villagers'), false);
});

test('avviso villager: si ripete se la produzione resta ferma', () => {
  const { c, alerts } = setup();
  run(c, 0, 120, () => 10);
  assert.ok(alerts.length >= 3, `attesi più avvisi, ricevuti ${alerts.length}`);
});

// ---------------------------------------------------------------------
// Letture delle risorse, avvisi e avanzamento della build
// ---------------------------------------------------------------------

function coachWith(steps = [{ trigger: 'manual', value: '', text: 'a' }], alerts = {}) {
  const s = JSON.parse(JSON.stringify(defaultSettings));
  Object.assign(s.alerts.floatingResources, alerts.floating || {});
  const c = new Coach();
  c.configure(s);
  c.setBuild({ id: 'x', villagerGoal: 100, steps });
  c.setActive(true, 0);
  const fired = [];
  c.on('alert', (a) => fired.push(a));
  return { c, fired };
}

test('risorse: un valore che sale a ogni lettura viene accettato', () => {
  const { c } = coachWith();
  for (let i = 0; i < 10; i++) c.update({ food: 300 + i * 30 }, i * 1500);
  assert.strictEqual(c.fresh('food', 9 * 1500), 570);
});

test("risorse: un errore dell'OCR su una cifra non viene accettato", () => {
  const { c } = coachWith();
  c.update({ wood: 1250 }, 0);
  c.update({ wood: 1260 }, 1500);
  c.update({ wood: 7260 }, 3000); // 1 letto come 7
  assert.strictEqual(c.fresh('wood', 3000), 1260);
  c.update({ wood: 1270 }, 4500); // non confermato dalla lettura sbagliata
  assert.strictEqual(c.fresh('wood', 4500), 1260);
  c.update({ wood: 1280 }, 6000);
  assert.strictEqual(c.fresh('wood', 6000), 1280);
  c.update({ wood: 128 }, 7500); // cifra persa
  assert.strictEqual(c.fresh('wood', 7500), 1280);
});

test('risorse: una spesa grande si accetta alla seconda lettura coerente', () => {
  const { c } = coachWith();
  c.update({ gold: 1300 }, 0);
  c.update({ gold: 1310 }, 1500);
  c.update({ gold: 310 }, 3000);
  assert.strictEqual(c.fresh('gold', 3000), 1310);
  c.update({ gold: 320 }, 4500);
  assert.strictEqual(c.fresh('gold', 4500), 320);
});

test('risorse accumulate: avviso anche con depositi a ogni lettura', () => {
  const { c, fired } = coachWith(undefined, { floating: { enabled: true, threshold: 600, graceSeconds: 25 } });
  for (let t = 0; t <= 40000; t += 1500) c.update({ food: 700 + t / 100 }, t);
  const first = fired.find((a) => a.id === 'float-food');
  assert.ok(first, "l'avviso deve scattare");
});

test('risorse accumulate: una lettura mancata non fa ripartire l’attesa', () => {
  const { c, fired } = coachWith(undefined, { floating: { enabled: true, threshold: 600, graceSeconds: 25 } });
  let t = 0;
  for (; t <= 15000; t += 1500) c.update({ food: 800 }, t);
  for (const miss of [16500, 18000, 19500, 21000, 22500]) c.update({ food: null }, miss); // 7,5 s illeggibile
  for (t = 24000; t <= 27000; t += 1500) c.update({ food: 810 }, t);
  assert.ok(fired.some((a) => a.id === 'float-food'), 'scatta a 25 s dalla prima lettura sopra soglia');
});

test('avvisi: si spengono quando la zona resta illeggibile a lungo (fine partita, menu)', () => {
  const { c } = coachWith();
  for (let t = 0; t <= 10000; t += 1000) c.update({ villagers: 10, idle: 2 }, t);
  assert.ok(c.alerts.has('idle'));
  c.update({ villagers: null, idle: null }, 14000);
  assert.ok(c.alerts.has('idle'), 'una lettura mancata non spegne l’avviso');
  c.update({ villagers: null, idle: null }, 26000);
  assert.strictEqual(c.alerts.has('idle'), false);
});

test('build: step a villager, a tempo e a risorse avanzano da soli', () => {
  const { c } = coachWith([
    { trigger: 'time', value: '0:00', text: 'inizio' },
    { trigger: 'villagers', value: '8', text: 'a 8 villager' },
    { trigger: 'food', value: '400', text: 'cibo per la feudale' },
    { trigger: 'time', value: '5:00', text: 'a 5 minuti' },
  ]);
  c.update({ villagers: 6, clock: 0 }, 0);
  assert.strictEqual(c.stepIndex, 0);
  c.update({ villagers: 8, clock: 60 }, 60000);
  c.update({ villagers: 8, clock: 61 }, 61000);
  assert.strictEqual(c.stepIndex, 1);
  // cibo che sale a ogni lettura: basta la coerenza tra due letture
  for (let i = 0; i < 6; i++) c.update({ villagers: 8, food: 330 + i * 20, clock: 62 + i }, 62000 + i * 1000);
  assert.strictEqual(c.stepIndex, 2);
  c.update({ villagers: 9, clock: 300 }, 300000);
  assert.strictEqual(c.stepIndex, 3);
});

test("nuova partita: l'orologio che torna a 0 riporta la build allo step 1", () => {
  const { c, fired } = coachWith([
    { trigger: 'time', value: '0:00', text: 'inizio' },
    { trigger: 'time', value: '1:00', text: 'dopo' },
  ]);
  c.update({ villagers: 6, clock: 0 }, 0);
  c.update({ villagers: 6, clock: 120 }, 120000);
  assert.strictEqual(c.stepIndex, 1);
  c.update({ villagers: 6, clock: 3 }, 130000); // una sola lettura non basta (errore OCR)
  assert.strictEqual(c.stepIndex, 1);
  c.update({ villagers: 6, clock: 4 }, 131000);
  assert.strictEqual(c.stepIndex, 0);
  assert.ok(fired.some((a) => a.id === 'match'));
});

test('anticipo/ritardo: scarto con cui si raggiunge lo step rispetto al tempo previsto', () => {
  const { c } = coachWith([
    { trigger: 'time', value: '0:00', text: 'inizio' },
    { trigger: 'villagers', value: '8', at: '0:40', text: 'a 8 villager' },
    { trigger: 'villagers', value: '10', at: '1:20', text: 'a 10 villager' },
  ]);
  c.update({ villagers: 6, clock: 0 }, 0);
  assert.strictEqual(c.state(0).pace, null); // niente da confrontare ancora
  // 8 villager a 0:55 (conferma alla seconda lettura): 15 s di ritardo
  c.update({ villagers: 8, clock: 54 }, 54000);
  c.update({ villagers: 8, clock: 55 }, 55000);
  assert.strictEqual(c.stepIndex, 1);
  assert.deepStrictEqual(c.state(55000).pace, { delta: 15, live: false });
  // 1:20 + 10 s di tolleranza superati senza il 10° villager: il ritardo cresce in diretta
  c.update({ villagers: 9, clock: 95 }, 95000);
  assert.deepStrictEqual(c.state(95000).pace, { delta: 15, live: true });
  // 10 villager a 1:10: 10 s di anticipo
  const { c: c2 } = coachWith([
    { trigger: 'time', value: '0:00', text: 'inizio' },
    { trigger: 'villagers', value: '10', at: '1:20', text: 'a 10 villager' },
  ]);
  c2.update({ villagers: 10, clock: 69 }, 69000);
  c2.update({ villagers: 10, clock: 70 }, 70000);
  assert.deepStrictEqual(c2.state(70000).pace, { delta: -10, live: false });
});

test('anticipo/ritardo: gli step a tempo e quelli senza tempo previsto non contano', () => {
  const { c } = coachWith([
    { trigger: 'time', value: '0:00', text: 'inizio' },
    { trigger: 'time', value: '1:00', at: '1:00', text: 'a un minuto' },
    { trigger: 'villagers', value: '12', text: 'senza tempo previsto' },
  ]);
  c.update({ villagers: 6, clock: 61 }, 61000);
  assert.strictEqual(c.stepIndex, 1);
  c.update({ villagers: 7, clock: 400 }, 400000);
  assert.strictEqual(c.state(400000).pace, null);
});

test('anticipo/ritardo: una nuova partita azzera gli step raggiunti', () => {
  const { c } = coachWith([
    { trigger: 'time', value: '0:00', text: 'inizio' },
    { trigger: 'villagers', value: '8', at: '0:40', text: 'a 8 villager' },
  ]);
  c.update({ villagers: 8, clock: 50 }, 50000);
  c.update({ villagers: 8, clock: 51 }, 51000);
  assert.ok(c.state(51000).pace);
  c.resetMatch();
  assert.deepStrictEqual(c.reached, {});
  assert.strictEqual(c.stepIndex, 0);
});

test('case: avviso quando mancano pochi posti, mai con il limite al massimo', () => {
  const { c, fired } = coachWith();
  for (let t = 0; t < 4; t++) c.update({ pop: 44, popCap: 50 }, t * 1000);
  assert.equal(c.alerts.has('house'), false); // 6 posti liberi, margine 4
  for (let t = 4; t < 8; t++) c.update({ pop: 47, popCap: 50 }, t * 1000);
  assert.equal(c.alerts.has('house'), true);
  assert.match(c.alerts.get('house').text, /47\/50/);
  // casa costruita: il limite sale e l'avviso si spegne
  for (let t = 8; t < 12; t++) c.update({ pop: 47, popCap: 60 }, t * 1000);
  assert.equal(c.alerts.has('house'), false);
  for (let t = 12; t < 16; t++) c.update({ pop: 198, popCap: 200 }, t * 1000);
  assert.equal(c.alerts.has('house'), false);
  assert.ok(fired.some((a) => a.id === 'house'));
});

test('case: con la popolazione al limite l’avviso villager lascia parlare quello delle case', () => {
  const { c } = coachWith();
  for (let t = 0; t <= 60; t++) c.update({ villagers: 20, pop: 30, popCap: 30 }, t * 1000);
  assert.equal(c.alerts.has('villagers'), false);
  assert.match(c.alerts.get('house').text, /al limite \(30\/30\)/);
});

test('risorse accumulate: nessun avviso per la risorsa che lo step successivo fa accumulare', () => {
  const { c } = coachWith(
    [
      { trigger: 'manual', value: '', text: 'Raccogli per la feudale' },
      { trigger: 'food', value: '900', text: 'Età II' },
    ],
    { floating: { enabled: true, threshold: 600, graceSeconds: 5 } }
  );
  for (let t = 0; t <= 20; t++) c.update({ food: 700 + t * 5, wood: 650 }, t * 1000);
  assert.equal(c.alerts.has('float-food'), false); // accumulo voluto
  assert.equal(c.alerts.has('float-wood'), true); // il legno invece andrebbe speso
});
