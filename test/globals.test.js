// Gli script dell'interfaccia (renderer/app/index.html) condividono lo stesso ambito globale: due funzioni con lo
// stesso nome in file diversi non danno errore, l'ultima sostituisce l'altra in silenzio (è successo con
// filtersHtml di counter.js e teambuilder.js: la Counter Matrix mostrava i filtri del Team Builder).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const APP = path.join(__dirname, '..', 'renderer', 'app');

test('nessun nome globale duplicato tra gli script dell’interfaccia', () => {
  const html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(scripts.length > 5);
  const seen = new Map();
  const dup = [];
  for (const file of scripts) {
    const src = fs.readFileSync(path.join(APP, file), 'utf8');
    // dichiarazioni al livello più alto (a inizio riga): function, class, const, let, var
    for (const m of src.matchAll(/^(?:async\s+)?(?:function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)) {
      const name = m[1];
      if (seen.has(name) && seen.get(name) !== file) dup.push(`${name}: ${seen.get(name)} e ${file}`);
      else seen.set(name, file);
    }
  }
  assert.deepStrictEqual(dup, []);
});
