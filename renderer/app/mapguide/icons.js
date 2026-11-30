// Mappa interattiva — icone SVG semplici e originali, una per categoria. Ogni icona è disegnata in un box 24×24
// centrato in (0,0) (da -12 a 12): per sostituirne una basta cambiare la stringa qui.
// Globale `MGIcons`.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MGIcons = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // Colore di ogni categoria (marker semplici, chip e inventario)
  const COLORS = {
    gold: '#f2c94c',
    stone: '#b8bcc6',
    wood: '#4caf6a',
    relic: '#e9e2c9',
    trade: '#e0a14a',
    sacred: '#c58cf0',
    sheep: '#f4f1ea',
    berries: '#d9466f',
    deer: '#c58a4f',
    boar: '#8a5a3c',
    fish: '#6ec3e8',
  };

  const ICONS = {
    // pepite: tre rombi
    gold: '<path d="M-7 2l4-5 4 5-4 5zM1 -3l4-5 4 5-4 5zM-2 -8l3-3 3 3-3 3z"/>',
    // blocchi squadrati
    stone: '<path d="M-9 1h8v8h-8zM1 -3h8v12h-8zM-6 -8h9v7h-9z"/>',
    // abete
    wood: '<path d="M0 -11l7 9h-4l5 7h-16l5-7h-4z"/><path d="M-1.5 5h3v6h-3z"/>',
    // reliquiario: croce dentro un arco
    relic: '<path d="M-7 10v-11a7 7 0 0 1 14 0v11z" fill-opacity=".35"/><path d="M-1.5 -6h3v4h4v3h-4v7h-3v-7h-4v-3h4z"/>',
    // bancarella: tenda a strisce e banco
    trade: '<path d="M-10 -3l3-7h14l3 7z"/><path d="M-8 -1h16v10h-16z" fill-opacity=".45"/><path d="M-3 2h6v7h-6z"/>',
    // sito sacro: stella a otto punte
    sacred: '<path d="M0 -11l2.5 6 6-2.5-2.5 6 6 2.5-6 2.5 2.5 6-6-2.5-2.5 6-2.5-6-6 2.5 2.5-6-6-2.5 6-2.5-2.5-6 6 2.5z"/>',
    // pecora: nuvola di lana con muso
    sheep: '<circle cx="-4" cy="-1" r="5"/><circle cx="2" cy="-3" r="5"/><circle cx="3" cy="3" r="4.5"/><circle cx="-3" cy="4" r="4"/><circle cx="8" cy="-2" r="3" fill="#3a3a3a"/>',
    // bacche: grappolo
    berries: '<circle cx="-4" cy="2" r="4"/><circle cx="4" cy="2" r="4"/><circle cx="0" cy="-4" r="4"/><path d="M0 -8c1-3 4-4 6-3" fill="none" stroke="#4caf6a" stroke-width="2"/>',
    // cervo: testa con corna
    deer: '<path d="M-3 -2h6l2 5-5 7-5-7z"/><path d="M-3 -2l-3-6-3 1M-6 -8l-1-3M3 -2l3-6 3 1M6 -8l1-3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    // cinghiale: corpo con zanne
    boar: '<path d="M-10 2c0-6 5-9 11-9 5 0 9 3 9 7v3l-3 3h-4l-1 3h-3l-1-3h-4l-1 3h-3z"/><path d="M8 3l3 -2" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>',
    // pesce: corpo a goccia con coda
    fish: '<path d="M-9 0c4-6 11-6 15 0-4 6-11 6-15 0z"/><path d="M6 0l5-5v10z"/><circle cx="-4" cy="-1" r="1.3" fill="#0b0d12"/>',
  };

  // Icona della categoria colorata, posizionata in (x, y) con scala s
  const draw = (cat, x, y, s = 1) =>
    `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${s})" fill="${COLORS[cat]}" color="${COLORS[cat]}">${ICONS[cat] || ''}</g>`;

  // Icona per i chip (svg autonomo)
  const chip = (cat) => `<svg class="mg-ico" viewBox="-12 -12 24 24" aria-hidden="true"><g fill="${COLORS[cat]}" color="${COLORS[cat]}">${ICONS[cat] || ''}</g></svg>`;

  return { COLORS, ICONS, draw, chip };
});
