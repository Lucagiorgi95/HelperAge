// Lettura dei numeri dall'OCR: popolazione, zona villager e soglia per zona (senza Electron né tesseract).
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseValue, readingValues, zoneThreshold } = require('../src/vision');

test('popolazione: "46/50" → usata e limite', () => {
  assert.deepEqual(parseValue('pop', '46/50'), [46, 50]);
  assert.deepEqual(parseValue('pop', ' 46 / 50 '), [46, 50]);
  assert.equal(parseValue('pop', '46'), null);
});

test('villager: la popolazione selezionata per errore non viene scambiata per i villager', () => {
  assert.equal(parseValue('villagers', '46/50'), null);
  assert.equal(parseValue('villagers', '23'), 23);
  assert.equal(parseValue('villagers', '/23'), 23); // un tratto dell'icona letto come "/" non conta
  assert.equal(parseValue('idle', ''), 0);
  assert.equal(parseValue('clock', '12:05'), 725);
});

test('letture per il coach: la popolazione diventa pop e popCap', () => {
  const v = readingValues({ villagers: { value: 23 }, pop: { value: [46, 50] }, food: { value: null } });
  assert.deepEqual(v, { villagers: 23, pop: 46, popCap: 50, food: null });
  assert.deepEqual(readingValues({ pop: { value: null } }), { pop: null, popCap: null });
});

test('soglia di luminosità: quella della zona se impostata, altrimenti quella generale', () => {
  const ocr = { threshold: 150, zones: { villagers: 180, idle: 0, clock: 'x' } };
  assert.equal(zoneThreshold(ocr, 'villagers'), 180);
  assert.equal(zoneThreshold(ocr, 'idle'), 150);
  assert.equal(zoneThreshold(ocr, 'clock'), 150);
  assert.equal(zoneThreshold({ threshold: 140 }, 'food'), 140);
});
