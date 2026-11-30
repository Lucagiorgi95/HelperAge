// Mappa interattiva — costanti: l'UNICO posto dove sono definite le quantità per unità e le etichette.
// I dati delle mappe contengono solo conteggi e posizioni: i totali si calcolano sempre da qui.
// Quantità indicative, segnaposto da verificare in gioco: cambiale qui e tutti i totali si aggiornano.
// UMD: globale `MGResources` nel renderer, module.exports in Node (test).

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MGResources = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // Tipi di marker
  const TYPES = ['gold', 'stone', 'wood', 'relic', 'trade', 'sacred', 'food'];

  // Miniere: taglie e quantità per singola miniera
  const MINE_SIZES = ['small', 'normal'];
  const MINE_AMOUNT = {
    gold: { small: 200, normal: 2000 },
    stone: { small: 200, normal: 2000 },
  };

  // Legno per albero (un marker "wood" è un bosco: count = numero di alberi)
  const WOOD_PER_TREE = 200;

  // Cibo per unità (pecora, cespuglio di bacche, cervo, cinghiale, banco di pesci)
  const FOOD_KINDS = ['sheep', 'berries', 'deer', 'boar', 'fish'];
  const FOOD_AMOUNT = { sheep: 150, berries: 200, deer: 200, boar: 800, fish: 400 };

  // Obiettivi: si contano, non hanno una quantità
  const OBJECTIVES = ['relic', 'trade', 'sacred'];

  // Formati e numero di giocatori (dalla modalità classificata)
  const FORMATS = { '1v1': 2, '2v2': 4, '3v3': 6, '4v4': 8 };
  const MODE_FORMAT = { rm_solo: '1v1', rm_2v2: '2v2', rm_3v3: '3v3', rm_4v4: '4v4' };

  // Colori dei giocatori: squadra 1 nei toni del blu/verde, squadra 2 nei toni del rosso/giallo
  const PLAYER_COLORS = {
    blue: '#3d7fe0',
    cyan: '#3dc6e0',
    green: '#47b54a',
    purple: '#9b59d0',
    red: '#e0483d',
    orange: '#f08a2c',
    yellow: '#e6c52e',
    pink: '#e05aa8',
  };
  const TEAM_COLORS = { 1: ['blue', 'cyan', 'green', 'purple'], 2: ['red', 'orange', 'yellow', 'pink'] };

  // Tipi di mappa
  const MAP_TYPES = ['open', 'closed', 'hybrid', 'water'];

  // Biomi: decidono i colori del terreno e dei boschi nel disegno
  const BIOMES = ['arid', 'temperate', 'lush', 'marsh', 'coast'];

  // Terreno disegnato sotto i marker (coordinate nel quadrato non ruotato)
  const TERRAIN_KINDS = ['water', 'land', 'river', 'cliff', 'hill', 'marsh'];

  // Categorie dei filtri: ogni marker appartiene a esattamente una categoria
  const CATEGORIES = ['gold', 'stone', 'wood', 'relic', 'trade', 'sacred', ...FOOD_KINDS];
  const categoryOf = (item) => (item.type === 'food' ? item.kind : item.type);

  // Etichette (italiano)
  const LABELS = {
    cat: {
      gold: 'Oro',
      stone: 'Pietra',
      wood: 'Legno',
      relic: 'Reliquie',
      trade: 'Commercio',
      sacred: 'Siti sacri',
      sheep: 'Pecore',
      berries: 'Bacche',
      deer: 'Cervi',
      boar: 'Cinghiali',
      fish: 'Pesci',
    },
    one: { relic: 'Reliquia', trade: 'Punto commerciale', sacred: 'Sito sacro' },
    row: {
      normal_gold: 'Oro normale',
      small_gold: 'Oro piccolo',
      normal_stone: 'Pietra normale',
      small_stone: 'Pietra piccola',
      trees: 'Alberi',
    },
    type: { open: 'Aperta', closed: 'Chiusa', hybrid: 'Ibrida', water: 'Acqua' },
  };

  return {
    TYPES,
    MINE_SIZES,
    MINE_AMOUNT,
    WOOD_PER_TREE,
    FOOD_KINDS,
    FOOD_AMOUNT,
    OBJECTIVES,
    FORMATS,
    MODE_FORMAT,
    PLAYER_COLORS,
    TEAM_COLORS,
    MAP_TYPES,
    TERRAIN_KINDS,
    BIOMES,
    CATEGORIES,
    categoryOf,
    LABELS,
  };
});
