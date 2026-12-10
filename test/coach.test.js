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
