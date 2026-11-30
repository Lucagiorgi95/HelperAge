// Bandiere ufficiali delle civiltà di Age of Empires IV per Matchup Galaxy.
// Immagini in renderer/app/flags/<id>.png (104×56), prese da aoe4world/explorer (assets/flags).
// Age of Empires IV © Microsoft Corporation: usate secondo le Game Content Usage Rules di Microsoft.
// Ogni bandiera è markup SVG in un box 40×40 centrato in (0,0): chi la usa la ritaglia (cerchio di raggio 20).
// Espone la globale `CivFlags` (e module.exports per i test).

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CivFlags = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const IDS = [
    'english', 'french', 'hre', 'rus', 'mongols', 'chinese', 'delhi', 'abbasid', 'ottomans', 'malians', 'byzantines',
    'japanese', 'ayyubids', 'jeanne', 'dragon', 'zhuxi', 'templar', 'lancaster', 'goldenhorde', 'macedonian', 'sengoku',
    'tughlaq', 'vikings', 'jin', 'scots',
  ];
  const HAS = new Set(IDS);

  const url = (id) => (HAS.has(id) ? `flags/${id}.png` : null);

  // "slice": la bandiera riempie il box tagliando i lati, così l'emblema centrale resta visibile nel cerchio
  function get(id) {
    const src = url(id);
    if (!src) return '<rect x="-20" y="-20" width="40" height="40" fill="#3a4050"/>';
    return `<rect x="-20" y="-20" width="40" height="40" fill="#1a1f2c"/><image href="${src}" x="-20" y="-20" width="40" height="40" preserveAspectRatio="xMidYMid slice"/>`;
  }

  return { IDS, url, get };
});
