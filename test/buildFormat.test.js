const test = require('node:test');
const assert = require('node:assert');
const { parseBuilds } = require('../renderer/app/buildFormat');

const bo = {
  id: 'bo-1',
  title: 'Fast Castle',
  difficulty: 2,
  description: 'Build veloce',
  map: 'Arabia',
  author_nickname: 'Luca',
  steps: [
    { time: '00:00', action: '6 villager sulle pecore', note: '' },
    { time: '01:30', action: 'Casa', note: 'con il villager 7' },
    { time: '01:30', action: 'Mulino', note: '' },
    { time: '', action: '', note: '' },
    { time: '00:05:10', action: 'Età III', note: '' },
  ],
};

test('aoe4guide.it: build singola', () => {
  const [b] = parseBuilds(JSON.stringify(bo));
  assert.strictEqual(b.name, 'Fast Castle');
  assert.strictEqual(b.author, 'Luca');
  assert.deepStrictEqual(
    b.steps.map((s) => [s.trigger, s.value, s.text]),
    [
      ['time', '0:00', '6 villager sulle pecore'],
      ['time', '1:30', 'Casa — con il villager 7'],
      ['manual', '', 'Mulino'],
      ['time', '5:10', 'Età III'],
    ]
  );
  assert.match(b.notes, /Arabia/);
});

test('aoe4guide.it: riga civiltà con più build', () => {
  const list = parseBuilds([{ id: 'english', name: 'Inglesi', build_orders: [bo, { ...bo, title: 'Altra' }] }]);
  assert.strictEqual(list.length, 2);
  assert.strictEqual(list[0].civ, 'Inglesi');
});

test('formato HelperAGE non viene scambiato per aoe4guide.it', () => {
  const [b] = parseBuilds({ name: 'X', steps: [{ trigger: 'villagers', value: '8', text: 'a' }] });
  assert.strictEqual(b.steps[0].trigger, 'villagers');
});

test('aoe4guides.com: l\'orario della guida resta come tempo previsto anche sugli step a villager', () => {
  const [b] = parseBuilds({
    name: 'Feudale veloce',
    civilization: 'English',
    build_order: [
      { time: '0:00', villager_count: 6, resources: { food: 6 }, notes: ['Pecore'] },
      { time: '0:40', villager_count: 8, resources: { food: 6, wood: 2 }, notes: ['Legno'] },
      { time: '1:10', villager_count: 8, resources: {}, notes: ['Casa'] },
      { time: '', villager_count: 10, resources: {}, notes: ['Senza orario'] },
    ],
  });
  assert.deepStrictEqual(
    b.steps.map((s) => [s.trigger, s.value, s.at]),
    [
      ['villagers', '6', '0:00'],
      ['villagers', '8', '0:40'],
      ['time', '1:10', '1:10'],
      ['villagers', '10', ''],
    ]
  );
});

test('tempo previsto: accettato solo nel formato m:ss (anche h:mm:ss), altrimenti vuoto', () => {
  const [b] = parseBuilds({
    name: 'X',
    steps: [
      { trigger: 'villagers', value: '8', at: '01:05', text: 'a' },
      { trigger: 'villagers', value: '9', at: '0:01:30', text: 'b' },
      { trigger: 'villagers', value: '10', at: '1:75', text: 'c' },
      { trigger: 'villagers', value: '11', at: '<b>', text: 'd' },
      { trigger: 'villagers', value: '12', text: 'e' },
    ],
  });
  assert.deepStrictEqual(b.steps.map((s) => s.at), ['1:05', '1:30', '', '', '']);
  // aoe4guide.it: anche lo step manuale (stesso orario del precedente) tiene il suo orario
  const [it] = parseBuilds(JSON.stringify(bo));
  assert.deepStrictEqual(it.steps.map((s) => s.at), ['0:00', '1:30', '1:30', '5:10']);
});
