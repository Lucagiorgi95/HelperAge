// Impostazioni e build di esempio caricate al primo avvio.

const defaultSettings = {
  processNames: ['RelicCardinal.exe'], // eseguibile di AoE4 (Steam / Xbox)
  displayId: null, // null = schermo principale
  scanIntervalMs: 1500,
  autoResetMatch: true, // riparte dallo step 1 quando rileva una nuova partita
  activeBuildId: 'sample-english',
  overlay: {
    autoShow: true, // mostra l'overlay quando il gioco è aperto
    hideFromCapture: true, // esclude l'overlay dagli screenshot (così l'OCR non legge sé stesso)
    x: 12,
    y: 110,
    width: 340,
    height: 560,
    opacity: 0.78,
    fontSize: 14,
    stepsAhead: 3,
  },
  alerts: {
    repeatSeconds: 12,
    villagerProduction: { enabled: true, seconds: 28 },
    idleVillagers: { enabled: true, graceSeconds: 3 },
    floatingResources: { enabled: false, threshold: 600, graceSeconds: 25 },
    // case: avviso quando mancano `margin` posti o meno al limite di popolazione (serve la zona "Popolazione")
    housing: { enabled: true, margin: 4 },
    stepChange: { enabled: true, speak: true },
  },
  sound: { volume: 0.7, voice: true, voiceLang: 'it-IT' },
  // La tua civiltà ('' = dalla build attiva) e la tua lega per i win rate di AoE4 World ('' = tutte), le stesse
  // in tutta l'app. null = non ancora scelte: si riprendono quelle salvate prima in Matchup, Tier List, Mappe e Counter
  me: { civ: null, rankLevel: null },
  // Matchup Galaxy: valutazioni e note personali per matchup
  matchup: { personal: {} },
  // Tier List: scheda aperta, modalità (rm_solo = 1v1, rm_2v2, rm_3v3, rm_4v4) ed età mostrata
  tierlist: { tab: 'civs', mode: 'rm_solo', age: 'feudal' },
  // Mappe: modalità, mappe fuori pool visibili, ordinamento delle civiltà (delta | wr | share),
  // note personali { [nome mappa]: { notes } }
  // Team Builder: formato (rm_2v2, rm_3v3, rm_4v4), civiltà per posizione { formato: [id | null] },
  // mappa per formato { formato: id, 0 = tutte }, posizione per i suggerimenti, civiltà per filtrare i migliori duo
  teams: { format: 'rm_2v2', slots: {}, map: {}, focus: 1, duoCiv: '' },
  // Counter Matrix: età (2 feudale, 3 castelli, 4 imperiale), civiltà nemica ('' = tutte),
  // famiglia di unità, ricerca e composizione nemica [{ id, count }]
  counter: { age: 3, enemyCiv: '', family: '', q: '', enemy: [] },
  maps: { mode: 'rm_solo', showAll: false, sort: 'delta', atlas: {} },
  // zones: soglia di luminosità per singola zona { villagers: 170, … } (le altre usano threshold)
  ocr: { threshold: 150, lightText: true, zones: {} },
  // Regioni dello schermo in frazioni (0..1) di larghezza/altezza: {x, y, w, h}
  regions: {
    villagers: null,
    idle: null,
    pop: null,
    clock: null,
    food: null,
    wood: null,
    gold: null,
    stone: null,
  },
  hotkeys: {
    next: 'Control+Alt+Right',
    prev: 'Control+Alt+Left',
    toggleOverlay: 'Control+Alt+O',
    resetTimer: 'Control+Alt+R',
  },
};

// trigger: 'villagers' (avanza quando i villager >= value), 'time' (value = "mm:ss"), 'manual'
const defaultBuilds = [
  {
    id: 'sample-english',
    name: 'Inglesi – Feudale veloce (esempio)',
    civ: 'Inglesi',
    villagerGoal: 100,
    notes: 'Build di esempio: modificala con i tuoi tempi.',
    steps: [
      { trigger: 'time', value: '0:00', text: '6 villager sulle pecore. 1 villager costruisce una casa. Esploratore cerca pecore.', food: 6, wood: 0, gold: 0, stone: 0 },
      { trigger: 'villagers', value: '8', text: 'Nuovi villager al legno: costruisci un campo di raccolta vicino agli alberi.', food: 6, wood: 2, gold: 0, stone: 0 },
      { trigger: 'villagers', value: '11', text: 'Mulino vicino ai cespugli di bacche, nuovi villager alle bacche.', food: 9, wood: 2, gold: 0, stone: 0 },
      { trigger: 'villagers', value: '14', text: '2 villager costruiscono un campo di raccolta all\'oro.', food: 9, wood: 3, gold: 2, stone: 0 },
      { trigger: 'villagers', value: '17', text: 'Prepara 400 cibo e 200 oro per il monumento dell\'età feudale.', food: 10, wood: 4, gold: 3, stone: 0 },
      { trigger: 'villagers', value: '19', text: 'Passaggio all\'età feudale: 2 villager costruiscono il monumento. Il centro città continua a produrre!', food: 10, wood: 5, gold: 4, stone: 0 },
      { trigger: 'villagers', value: '24', text: 'Caserma + 2 case. Inizia le fattorie quando finiscono le pecore.', food: 12, wood: 7, gold: 5, stone: 0 },
      { trigger: 'villagers', value: '30', text: 'Fabbro, upgrade dell\'economia (orzo/seghe). Continua con le case.', food: 14, wood: 9, gold: 7, stone: 0 },
    ],
  },
  {
    id: 'sample-boom',
    name: 'Generica – Boom economico (esempio)',
    civ: 'Qualsiasi',
    villagerGoal: 120,
    notes: 'Scheletro generico basato sul tempo.',
    steps: [
      { trigger: 'time', value: '0:00', text: 'Villager al cibo, produzione continua dal centro città.', food: 6, wood: 0, gold: 0, stone: 0 },
      { trigger: 'time', value: '2:00', text: 'Campo di raccolta legno + mulino.', food: 7, wood: 3, gold: 0, stone: 0 },
      { trigger: 'time', value: '4:00', text: 'Oro: prepara il passaggio d\'età.', food: 8, wood: 4, gold: 3, stone: 0 },
      { trigger: 'time', value: '6:00', text: 'Secondo centro città.', food: 10, wood: 8, gold: 4, stone: 2 },
      { trigger: 'manual', value: '', text: 'Passa al castello quando hai le risorse.', food: 14, wood: 10, gold: 8, stone: 2 },
    ],
  },
];

module.exports = { defaultSettings, defaultBuilds };
