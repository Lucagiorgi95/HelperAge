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
