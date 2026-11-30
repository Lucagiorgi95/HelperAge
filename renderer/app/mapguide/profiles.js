// Mappa interattiva — profili delle mappe classificate: carattere tipico di ogni mappa.
// Le mappe di AoE4 si generano a caso a ogni partita: questi profili descrivono la disposizione TIPICA
// (dove c'è acqua, colline, scogliere, quanto legno o oro), non una partita reale. Sono stime da rifinire.
// Aggiungere o correggere una mappa = cambiare una voce qui (nome come su AoE4 World, minuscolo).
//
// biome: arid | temperate | lush | marsh | coast (colori del terreno e dei boschi)
// type: open | closed | hybrid | water
// features: elementi del terreno e risorse speciali (vedi layout.js)
// mods: moltiplicatori rispetto a una mappa standard (1 = normale) e numero di obiettivi
// UMD: globale `MGProfiles`.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MGProfiles = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const PROFILES = {
    'dry arabia': {
      biome: 'arid',
      type: 'open',
      desc: 'Mappa aperta e arida: boschi piccoli e sparsi, nessuna acqua. Favorisce le aperture aggressive.',
      features: [],
      mods: { wood: 0.8 },
    },
    atacama: {
      biome: 'arid',
      type: 'open',
      desc: 'Deserto aperto con pochissimo legno e oro abbondante: il legno diventa la risorsa da contendere.',
      features: [],
      mods: { wood: 0.5, gold: 1.5, berries: 0.6 },
    },
    lipany: {
      biome: 'temperate',
      type: 'open',
      desc: 'Pianura con alcune colline basse: spazio per le manovre di cavalleria.',
      features: [{ kind: 'hills', pairs: 3 }],
      mods: {},
    },
    cliffside: {
      biome: 'temperate',
      type: 'open',
      desc: 'Creste di scogliera dividono la mappa in corridoi: pochi passaggi da controllare.',
      features: [{ kind: 'cliffs', pairs: 3 }],
      mods: { stone: 1.3 },
    },
    fangs: {
      biome: 'arid',
      type: 'open',
      desc: 'Lunghe scogliere a forma di zanna partono dai bordi verso il centro e incanalano gli eserciti.',
      features: [{ kind: 'fangs' }],
      mods: {},
    },
    'golden pit': {
      biome: 'arid',
      type: 'open',
      desc: 'Una conca centrale piena d’oro, circondata da scogliere con pochi ingressi.',
      features: [{ kind: 'pit', gold: true }],
      mods: { gold: 0.8 },
    },
    'the pit': {
      biome: 'arid',
      type: 'open',
      desc: 'Conca centrale cinta da scogliere, con pietra e reliquie da contendere.',
      features: [{ kind: 'pit', gold: false }],
      mods: {},
    },
    highwoods: {
      biome: 'lush',
      type: 'closed',
      desc: 'Foreste fitte e alte: radure strette, molto legno e passaggi da difendere.',
      features: [{ kind: 'forest', pairs: 6 }],
      mods: { wood: 1.5 },
    },
    flankwoods: {
      biome: 'temperate',
      type: 'closed',
      desc: 'Grandi boschi sui fianchi proteggono le basi: il centro aperto è il campo di battaglia.',
      features: [{ kind: 'flank' }],
      mods: { wood: 1.3 },
    },
    'mountain clearing': {
      biome: 'temperate',
      type: 'closed',
      desc: 'Una radura centrale chiusa da montagne e boschi, con pochi varchi.',
      features: [{ kind: 'clearing' }],
      mods: { wood: 1.2 },
    },
    himeyama: {
      biome: 'lush',
      type: 'open',
      desc: 'Una montagna sacra al centro e alcuni laghetti: chi tiene la cima controlla la mappa.',
      features: [{ kind: 'mountain' }, { kind: 'ponds', pairs: 2 }],
      mods: {},
    },
    'king of the hill': {
      biome: 'temperate',
      type: 'open',
      desc: 'Una grande collina centrale con risorse e sito sacro: il controllo del centro decide la partita.',
      features: [{ kind: 'hill-center' }],
      mods: {},
    },
    'hill and dale': {
      biome: 'temperate',
      type: 'open',
      desc: 'Colline e valli alternate: le alture danno vantaggio alle unità a distanza.',
      features: [{ kind: 'hills', pairs: 4 }],
      mods: {},
    },
    'golden heights': {
      biome: 'arid',
      type: 'open',
      desc: 'Colline con oro in cima: miniere ricche ma esposte.',
      features: [{ kind: 'hills', pairs: 3, gold: true }],
      mods: { gold: 0.8 },
    },
    marshland: {
      biome: 'marsh',
      type: 'hybrid',
      desc: 'Paludi basse e pozze: tanta caccia e bacche, movimenti rallentati nelle zone umide.',
      features: [{ kind: 'marsh', pairs: 5 }],
      mods: { berries: 1.5, hunt: 1.3, wood: 0.9 },
    },
    waterholes: {
      biome: 'arid',
      type: 'hybrid',
      desc: 'Pozze d’acqua sparse con pesci: piccole fonti di cibo extra vicino alle basi.',
      features: [{ kind: 'ponds', pairs: 4 }],
      mods: {},
    },
    sunkenlands: {
      biome: 'marsh',
      type: 'hybrid',
      desc: 'Un lago centrale e terre basse paludose: pesca al centro, terra ferma ai lati.',
      features: [{ kind: 'lake' }, { kind: 'marsh', pairs: 2 }],
      mods: {},
    },
    'relic river': {
      biome: 'temperate',
      type: 'hybrid',
      desc: 'Un fiume divide le squadre e porta molte reliquie sulle sponde e nei guadi.',
      features: [{ kind: 'river', width: 0.06, wave: 0.035 }],
      mods: { relics: 8 },
    },
    'snake river': {
      biome: 'temperate',
      type: 'hybrid',
      desc: 'Un fiume tortuoso separa le squadre: guadi stretti e pesca lungo le anse.',
      features: [{ kind: 'river', width: 0.055, wave: 0.1 }],
      mods: {},
    },
    'danube river': {
      biome: 'temperate',
      type: 'hybrid',
      desc: 'Un fiume largo e navigabile al centro: le navi contano quanto l’esercito di terra.',
      features: [{ kind: 'river', width: 0.11, wave: 0.03 }],
      mods: { fish: 1.5 },
    },
    waterlanes: {
      biome: 'coast',
      type: 'water',
      desc: 'Canali d’acqua paralleli tagliano la mappa: controllo navale e passaggi a terra.',
      features: [{ kind: 'lanes' }],
      mods: { fish: 1.3 },
    },
    baltic: {
      biome: 'coast',
      type: 'water',
      desc: 'Un mare interno separa le squadre: la flotta decide la partita.',
      features: [{ kind: 'sea' }],
      mods: { fish: 1.5 },
    },
    continental: {
      biome: 'coast',
      type: 'water',
      desc: 'Un grande continente circondato dal mare: battaglie a terra e pesca lungo le coste.',
      features: [{ kind: 'ocean' }],
      mods: { fish: 1.2 },
    },
    archipelago: {
      biome: 'coast',
      type: 'water',
      desc: 'Isole separate dal mare: ogni giocatore parte sulla sua isola, la marina è essenziale.',
      features: [{ kind: 'islands' }],
      mods: { fish: 1.5, wood: 0.8, hunt: 0.6 },
    },
  };

  // Mappa senza profilo (nuova o rara): disposizione standard
  const DEFAULT = {
    biome: 'temperate',
    type: 'open',
    desc: 'Profilo generico: questa mappa non ha ancora una disposizione tipica dedicata.',
    features: [],
    mods: {},
    generic: true,
  };

  const get = (name) => PROFILES[String(name || '').toLowerCase()] || DEFAULT;
  const has = (name) => String(name || '').toLowerCase() in PROFILES;

  return { PROFILES, DEFAULT, get, has };
});
