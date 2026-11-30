// Mappa interattiva — InventoryPanel: inventario delle risorse del formato scelto, raggruppato in
// Miniere, Legno, Cibo e Obiettivi, con righe "2× Oro normale 4.000" e totali stimati.
// I numeri arrivano da MGInventory.compute: qui si formatta soltanto.
// Globale `InventoryPanel`. Dipende da MGInventory, MGResources, MGIcons.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./inventory'), require('./resources'), require('./icons'));
  else root.InventoryPanel = factory(root.MGInventory, root.MGResources, root.MGIcons);
})(typeof self !== 'undefined' ? self : this, function (Inv, R, Icons) {
  const n = (v) => Number(v).toLocaleString('it-IT');
  const L = R.LABELS;

  const row = (cat, count, label, total, extra = '') =>
    `<li class="mg-row">${Icons.chip(cat)}<span class="mg-qty">${n(count)}×</span><span class="grow">${label}${extra ? ` <span class="mg-muted">${extra}</span>` : ''}</span>${
      total !== null ? `<span class="mg-amt">${n(total)}</span>` : ''
    }</li>`;

  const group = (title, rows, total) =>
    rows.length
      ? `<section class="mg-group"><h4>${title}${total ? `<span>${n(total)}</span>` : ''}</h4><ul>${rows.join('')}</ul></section>`
      : '';

  // Barre del riepilogo: quota di ogni risorsa sul totale stimato
  function summary(t) {
    const parts = [
      ['gold', 'Oro', t.gold],
      ['stone', 'Pietra', t.stone],
      ['wood', 'Legno', t.wood],
      ['berries', 'Cibo', t.food],
    ];
    return `<div class="mg-sum">${parts
      .map(
        ([cat, label, v]) => `<div class="mg-sum-item" style="--c:${Icons.COLORS[cat]}">
          <span class="mg-sum-l">${Icons.chip(cat)}${label}</span><b>${n(v)}</b>
        </div>`
      )
      .join('')}</div>`;
  }

  function render(data) {
    const inv = Inv.compute(data);
    const groupsCount = (g) => (g > 1 ? `${g} gruppi` : '');
    const mines = group(
      'Miniere',
      inv.mines.rows.map((r) => row(r.type, r.count, L.row[r.key], r.total)),
      inv.totals.gold + inv.totals.stone
    );
    const wood = group(
      'Legno',
      inv.wood.rows.map((r) => row('wood', r.count, L.row.trees, r.total, `${r.groups} boschi`)),
      inv.totals.wood
    );
    const food = group(
      'Cibo',
      inv.food.rows.map((r) => row(r.kind, r.count, L.cat[r.kind], r.total, groupsCount(r.groups))),
      inv.totals.food
    );
    const obj = Object.entries(inv.objectives).filter(([, v]) => v);
    const objectives = group(
      'Obiettivi',
      obj.map(([k, v]) => row(k, v, L.cat[k], null)),
      0
    );
    return `<div class="mg-inventory">
      ${summary(inv.totals)}
      <div class="mg-groups">${mines}${wood}${food}${objectives}</div>
      <p class="mg-note">Totali stimati: conteggi della disposizione tipica × quantità per unità indicative (oro normale 2.000, piccolo 200, albero 200…).</p>
    </div>`;
  }

  return { render };
});
