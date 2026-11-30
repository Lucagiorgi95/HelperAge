// Mappa interattiva — FilterBar: chip che accendono/spengono le categorie di marker sulla mappa.
// Chip come <button aria-pressed>. "Tutto" e "Tutto il cibo" agiscono sul loro gruppo:
// se il gruppo è tutto acceso lo spengono, altrimenti lo accendono.
// I chip delle categorie assenti nella mappa mostrano il conteggio 0 e restano cliccabili.
// Globale `FilterBar`. Dipende da MGResources, MGIcons.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./resources'), require('./icons'));
  else root.FilterBar = factory(root.MGResources, root.MGIcons);
})(typeof self !== 'undefined' ? self : this, function (R, Icons) {
  const MAIN = ['gold', 'stone', 'wood', 'relic', 'trade', 'sacred'];
  const FOOD = R.FOOD_KINDS;

  const allOn = (visible, cats) => cats.every((c) => visible.has(c));

  // Stato successivo dopo il click su un chip (funzione pura: restituisce un nuovo Set)
  function toggle(visible, chip) {
    const next = new Set(visible);
    const group = chip === 'all' ? R.CATEGORIES : chip === 'allFood' ? FOOD : [chip];
    const turnOn = !allOn(visible, group);
    for (const c of group) {
      if (turnOn) next.add(c);
      else next.delete(c);
    }
    return next;
  }

  // Numero di marker per categoria nella mappa mostrata
  function counts(data) {
    const c = Object.fromEntries(R.CATEGORIES.map((k) => [k, 0]));
    for (const r of data?.resources || []) c[R.categoryOf(r)]++;
    return c;
  }

  const chip = (id, label, pressed, { icon = '', n = null } = {}) =>
    `<button class="mg-chip ${pressed ? 'on' : ''} ${n === 0 ? 'none' : ''}" data-chip="${id}" aria-pressed="${pressed}" title="${label}${n !== null ? `: ${n} sulla mappa` : ''}">${icon}<span>${label}</span>${
      n !== null ? `<em>${n}</em>` : ''
    }</button>`;

  const STYLES = [
    ['real', 'Realistico'],
    ['icons', 'Icone'],
    ['dots', 'Punti'],
  ];

  function render({ data, visible, style = 'real' }) {
    const n = counts(data);
    const L = R.LABELS.cat;
    return `<div class="mg-filters">
      <div class="mg-frow">
        <span class="mg-flabel">Risorse</span>
        <div class="mg-chips" role="group" aria-label="Risorse da mostrare">
          ${chip('all', 'Tutto', allOn(visible, R.CATEGORIES))}
          ${MAIN.map((c) => chip(c, L[c], visible.has(c), { icon: Icons.chip(c), n: n[c] })).join('')}
        </div>
      </div>
      <div class="mg-frow">
        <span class="mg-flabel">Cibo</span>
        <div class="mg-chips" role="group" aria-label="Cibo per tipo">
          ${chip('allFood', 'Tutto il cibo', allOn(visible, FOOD))}
          ${FOOD.map((c) => chip(c, L[c], visible.has(c), { icon: Icons.chip(c), n: n[c] })).join('')}
        </div>
      </div>
      <div class="mg-frow">
        <span class="mg-flabel">Marker</span>
        <div class="mx-seg mg-seg" role="group" aria-label="Stile dei marker">
          ${STYLES.map(([v, l]) => `<button class="${style === v ? 'on' : ''}" data-markers="${v}" aria-pressed="${style === v}">${l}</button>`).join('')}
        </div>
      </div>
    </div>`;
  }

  return { MAIN, FOOD, STYLES, toggle, counts, render };
});
