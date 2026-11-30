// Map Guide — inventario delle risorse: conteggi dai dati × quantità per unità da resources.js.
// Nessun totale è scritto nei dati: tutto si calcola qui.
// UMD: globale `MGInventory` nel renderer, module.exports in Node.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./resources'));
  else root.MGInventory = factory(root.MGResources);
})(typeof self !== 'undefined' ? self : this, function (R) {
  // Restituisce:
  // {
  //   mines: { rows: [{ key, type, size, count, unit, total }], totals: { gold, stone } },
  //   wood:  { rows: [{ key, count (alberi), groups, unit, total }], total },
  //   food:  { rows: [{ key, kind, count, groups, unit, total }], total },
  //   objectives: { relic, trade, sacred },
  //   totals: { gold, stone, wood, food }
  // }
  function compute(data) {
    const res = Array.isArray(data?.resources) ? data.resources : [];

    // Miniere: una riga per tipo × taglia (prima le normali)
    const mines = [];
    for (const type of ['gold', 'stone']) {
      for (const size of [...R.MINE_SIZES].reverse()) {
        const count = res.filter((r) => r.type === type && r.size === size).length;
        if (!count) continue;
        const unit = R.MINE_AMOUNT[type][size];
        mines.push({ key: `${size}_${type}`, type, size, count, unit, total: count * unit });
      }
    }
    const mineTotal = (type) => mines.filter((m) => m.type === type).reduce((a, m) => a + m.total, 0);

    // Legno: un marker = un gruppo di alberi
    const woodItems = res.filter((r) => r.type === 'wood');
    const trees = woodItems.reduce((a, r) => a + r.count, 0);
    const wood = trees ? [{ key: 'trees', count: trees, groups: woodItems.length, unit: R.WOOD_PER_TREE, total: trees * R.WOOD_PER_TREE }] : [];

    // Cibo: una riga per tipo
    const food = R.FOOD_KINDS.map((kind) => {
      const items = res.filter((r) => r.type === 'food' && r.kind === kind);
      const count = items.reduce((a, r) => a + r.count, 0);
      const unit = R.FOOD_AMOUNT[kind];
      return { key: kind, kind, count, groups: items.length, unit, total: count * unit };
    }).filter((r) => r.count);

    const objectives = Object.fromEntries(R.OBJECTIVES.map((t) => [t, res.filter((r) => r.type === t).length]));

    const totals = {
      gold: mineTotal('gold'),
      stone: mineTotal('stone'),
      wood: wood.reduce((a, r) => a + r.total, 0),
      food: food.reduce((a, r) => a + r.total, 0),
    };
    return {
      mines: { rows: mines, totals: { gold: totals.gold, stone: totals.stone } },
      wood: { rows: wood, total: totals.wood },
      food: { rows: food, total: totals.food },
      objectives,
      totals,
    };
  }

  return { compute };
});
