// Matchup Galaxy: profili delle civiltà e motore che stima la durezza di ogni duello e genera un piano.
// Nessuna dipendenza dal DOM: espone la globale `Matchups`.
//
// Ogni civiltà ha:
//  - t:     punteggi 1..5 per fase e caratteristica (early = feudale, mid = castelli, late = imperiale,
//           eco = economia, mob = mobilità/raid, def = difese, siege = assedio/polvere da sparo)
//  - comp:  peso della composizione d'esercito tipica (arch = tiro, cav = cavalleria, inf = fanteria)
//  - units: unità chiave [nome, classe] → la classe decide il counter consigliato (UNIT_COUNTERS)
//  - plus / minus: punti di forza e debolezze in breve, citati nel piano
// I valori sono una stima di partenza: il giocatore può correggere la durezza e aggiungere note personali.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Matchups = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const PHASES = [
    ['early', 'Feudale'],
    ['mid', 'Castelli'],
    ['late', 'Imperiale'],
  ];

  const TRAITS = {
    early: 'Feudale',
    mid: 'Castelli',
    late: 'Imperiale',
    eco: 'Economia',
    mob: 'Mobilità',
    def: 'Difese',
    siege: 'Assedio',
  };

  const UNIT_COUNTERS = {
    archer: 'cavalleria pesante o uomini d’arme con armatura; mangonelli se sono in massa',
    heavyCav: 'lancieri in massa davanti e balestrieri dietro',
    lightCav: 'lancieri sulle risorse, torri e palizzate vicino ai villager',
    horseArcher: 'arcieri/balestrieri compatti vicino alle torri: non inseguirli con la fanteria',
    heavyInf: 'balestrieri o archibugieri, e cavalleria pesante sui fianchi',
    spear: 'arcieri: i lancieri non arrivano al contatto',
    camel: 'lancieri e fanteria: la tua cavalleria soffre contro i cammelli',
    elephant: 'lancieri in massa, balestrieri e uomini d’arme: mai cavalleria leggera',
    gunpowder: 'cavalleria che ingaggia subito, prima che sparino, e mangonelli',
    siege: 'cavalleria o fanteria veloce che scende sulle armi d’assedio',
    monk: 'cavalleria che caccia i monaci e rompe la formazione',
  };

  const CIVS = [
    {
      id: 'english', name: 'Inglesi', aliases: ['english', 'eng', 'inglese'],
      t: { early: 4, mid: 4, late: 3, eco: 4, mob: 2, def: 5, siege: 3 },
      comp: { arch: 0.6, cav: 0.1, inf: 0.3 },
      units: [['Arcieri lunghi', 'archer'], ['Uomini d’arme', 'heavyInf']],
      plus: ['Arcieri lunghi con gittata extra', 'Fattorie economiche e rete di castelli', 'Torri e mura molto solide'],
      minus: ['Poca mobilità', 'Cavalleria mediocre', 'Arcieri fragili in mischia'],
    },
    {
      id: 'french', name: 'Francesi', aliases: ['french', 'fre', 'francese'],
      t: { early: 5, mid: 4, late: 3, eco: 4, mob: 4, def: 2, siege: 3 },
      comp: { arch: 0.25, cav: 0.6, inf: 0.15 },
      units: [['Cavalieri reali', 'heavyCav'], ['Arbalétrier', 'archer']],
      plus: ['Cavalieri forti già in feudale', 'Economia rapida e commercio', 'Grande pressione presto'],
      minus: ['Difese nella media', 'Calano se l’aggressione fallisce', 'Cavalleria cara contro lancieri'],
    },
    {
      id: 'hre', name: 'Sacro Romano Impero', aliases: ['hre', 'holy roman empire', 'sacro romano'],
      t: { early: 3, mid: 4, late: 5, eco: 4, mob: 2, def: 4, siege: 3 },
      comp: { arch: 0.25, cav: 0.15, inf: 0.6 },
      units: [['Uomini d’arme', 'heavyInf'], ['Landsknecht', 'heavyInf']],
      plus: ['Prelati che ispirano i villager', 'Fanteria pesante d’élite', 'Imperiale molto forte (Aachen, reliquie)'],
      minus: ['Lenti negli spostamenti', 'Debole contro i raid a cavallo', 'Inizio meno esplosivo'],
    },
    {
      id: 'rus', name: 'Rus', aliases: ['rus', 'russi'],
      t: { early: 4, mid: 3, late: 4, eco: 4, mob: 4, def: 3, siege: 3 },
      comp: { arch: 0.4, cav: 0.4, inf: 0.2 },
      units: [['Arcieri a cavallo', 'horseArcher'], ['Monaci guerrieri', 'monk'], ['Streltsy', 'gunpowder']],
      plus: ['Oro dalla caccia (bounty)', 'Scout che cacciano e molestano', 'Forti in legno economici'],
      minus: ['Età dei castelli di transizione', 'Dipendono dalla caccia', 'Fanteria iniziale debole'],
    },
    {
      id: 'mongols', name: 'Mongoli', aliases: ['mongols', 'mon', 'mongoli'],
      t: { early: 5, mid: 4, late: 3, eco: 3, mob: 5, def: 1, siege: 3 },
      comp: { arch: 0.45, cav: 0.45, inf: 0.1 },
      units: [['Mangudai', 'horseArcher'], ['Keshik', 'heavyCav']],
      plus: ['Mobilità totale e raid continui', 'Edifici trasportabili', 'Doppia produzione con la pietra'],
      minus: ['Nessuna difesa vera', 'Soffrono contro torri e mura', 'Partite lunghe e statiche'],
    },
    {
      id: 'chinese', name: 'Cinesi', aliases: ['chinese', 'chi', 'cinesi', 'cinese'],
      t: { early: 2, mid: 3, late: 5, eco: 4, mob: 2, def: 4, siege: 5 },
      comp: { arch: 0.45, cav: 0.15, inf: 0.4 },
      units: [['Zhuge Nu', 'archer'], ['Granatieri', 'gunpowder'], ['Nido d’api', 'siege']],
      plus: ['Dinastie con bonus potenti', 'Polvere da sparo e assedio eccellenti', 'Tasse e funzionari'],
      minus: ['Inizio lento', 'Pochi strumenti contro i raid', 'Molto dipendenti dal tempo'],
    },
    {
      id: 'delhi', name: 'Sultanato di Delhi', aliases: ['delhi', 'del', 'sultanato'],
      t: { early: 2, mid: 4, late: 5, eco: 4, mob: 2, def: 4, siege: 3 },
      comp: { arch: 0.3, cav: 0.2, inf: 0.5 },
      units: [['Elefanti da guerra', 'elephant'], ['Uomini d’arme', 'heavyInf']],
      plus: ['Tecnologie gratuite (col tempo)', 'Elefanti devastanti', 'Studiosi e santuari'],
      minus: ['Ricerche lentissime all’inizio', 'Feudale debole', 'Esercito lento'],
    },
    {
      id: 'abbasid', name: 'Abbasidi', aliases: ['abbasid', 'abb', 'abbasidi', 'abbasid dynasty'],
      t: { early: 3, mid: 4, late: 3, eco: 4, mob: 3, def: 3, siege: 3 },
      comp: { arch: 0.35, cav: 0.35, inf: 0.3 },
      units: [['Cammellieri', 'camel'], ['Ghulam', 'heavyInf']],
      plus: ['Casa della Saggezza flessibile', 'Età dell’oro per l’economia', 'Cammelli che indeboliscono la cavalleria'],
      minus: ['Casa della Saggezza è un bersaglio', 'Pochi picchi netti', 'Arcieri nella media'],
    },
    {
      id: 'ottomans', name: 'Ottomani', aliases: ['ottomans', 'ott', 'ottomani'],
      t: { early: 3, mid: 4, late: 4, eco: 3, mob: 3, def: 3, siege: 5 },
      comp: { arch: 0.35, cav: 0.25, inf: 0.4 },
      units: [['Giannizzeri', 'gunpowder'], ['Grande bombarda', 'siege'], ['Sipahi', 'heavyCav']],
      plus: ['Unità militari gratuite dalle scuole', 'Visir con bonus', 'Bombarde potentissime'],
      minus: ['Economia nella media', 'Scuole vulnerabili', 'Esercito che cresce piano'],
    },
    {
      id: 'malians', name: 'Maliani', aliases: ['malians', 'mal', 'maliani'],
      t: { early: 4, mid: 4, late: 3, eco: 5, mob: 3, def: 2, siege: 2 },
      comp: { arch: 0.45, cav: 0.2, inf: 0.35 },
      units: [['Musofadi', 'heavyInf'], ['Lanciatori di giavellotto', 'archer'], ['Sofa', 'heavyCav']],
      plus: ['Miniere a fossa con oro infinito', 'Unità furtive', 'Bestiame ed economia flessibile'],
      minus: ['Assedio debole', 'Difese poco solide', 'Fragili se perdono le miniere'],
    },
    {
      id: 'byzantines', name: 'Bizantini', aliases: ['byzantines', 'byz', 'bizantini'],
      t: { early: 3, mid: 4, late: 5, eco: 3, mob: 3, def: 4, siege: 4 },
      comp: { arch: 0.3, cav: 0.3, inf: 0.4 },
      units: [['Catafratti', 'heavyCav'], ['Limitanei', 'spear'], ['Cheirosiphon', 'siege']],
      plus: ['Mercenari da ogni civiltà', 'Cisterne che potenziano le aree', 'Imperiale molto completo'],
      minus: ['Economia complessa da gestire', 'Olio d’oliva lento all’inizio', 'Bonus legati alle cisterne'],
    },
    {
      id: 'japanese', name: 'Giapponesi', aliases: ['japanese', 'jap', 'giapponesi'],
      t: { early: 3, mid: 4, late: 4, eco: 4, mob: 3, def: 3, siege: 4 },
      comp: { arch: 0.35, cav: 0.25, inf: 0.4 },
      units: [['Samurai', 'heavyInf'], ['Onna-bugeisha', 'spear'], ['Ozutsu', 'gunpowder']],
      plus: ['Fattorie-casa e pesca forte', 'Daimyo e shogunato', 'Fanteria d’élite versatile'],
      minus: ['Picchi meno netti in feudale', 'Unità care', 'Economia da costruire con calma'],
    },
    {
      id: 'ayyubids', name: 'Ayyubidi', aliases: ['ayyubids', 'ayy', 'ayyubidi'],
      t: { early: 4, mid: 4, late: 3, eco: 3, mob: 4, def: 2, siege: 3 },
      comp: { arch: 0.35, cav: 0.45, inf: 0.2 },
      units: [['Razziatori del deserto', 'lightCav'], ['Lancieri su cammello', 'camel']],
      plus: ['Ali che scelgono bonus su misura', 'Cavalleria leggera aggressiva', 'Età dell’oro'],
      minus: ['Difese limitate', 'Imperiale meno forte', 'Puniti se l’aggressione fallisce'],
    },
    {
      id: 'jeanne', name: 'Eredità di Giovanna d’Arco', aliases: ["jeanne d'arc", 'jeanne', 'jda', 'giovanna'],
      t: { early: 4, mid: 4, late: 3, eco: 3, mob: 4, def: 2, siege: 3 },
      comp: { arch: 0.3, cav: 0.5, inf: 0.2 },
      units: [['Giovanna d’Arco', 'heavyCav'], ['Cavalieri reali', 'heavyCav']],
      plus: ['Eroina che cresce di livello', 'Compagni d’élite', 'Pressione costante a cavallo'],
      minus: ['Dipendono da Giovanna', 'Economia meno forte dei Francesi', 'Difese medie'],
    },
    {
      id: 'dragon', name: 'Ordine del Drago', aliases: ['order of the dragon', 'dragon', 'otd', 'drago'],
      t: { early: 4, mid: 4, late: 4, eco: 3, mob: 2, def: 3, siege: 3 },
      comp: { arch: 0.3, cav: 0.25, inf: 0.45 },
      units: [['Uomini d’arme dorati', 'heavyInf'], ['Cavalieri dorati', 'heavyCav']],
      plus: ['Unità dorate fortissime 1 contro 1', 'Pochi villager ma efficienti', 'Ottimi negli scontri diretti'],
      minus: ['Popolazione ridotta: ogni perdita pesa', 'Lenti', 'Soffrono contro tiro di massa e raid'],
    },
    {
      id: 'zhuxi', name: 'Eredità di Zhu Xi', aliases: ["zhu xi's legacy", 'zhu xi', 'zxl', 'zhuxi'],
      t: { early: 3, mid: 4, late: 4, eco: 4, mob: 3, def: 4, siege: 4 },
      comp: { arch: 0.35, cav: 0.25, inf: 0.4 },
      units: [['Monaci Shaolin', 'monk'], ['Guardia imperiale', 'heavyInf'], ['Razziatori Yuan', 'lightCav']],
      plus: ['Dinastie con bonus permanenti', 'Fanteria Shaolin resistente', 'Buone difese'],
      minus: ['Picchi meno netti dei Cinesi', 'Feudale non esplosiva', 'Bersagli chiave da proteggere'],
    },
    {
      id: 'templar', name: 'Cavalieri Templari', aliases: ['knights templar', 'templar', 'kte', 'templari'],
      t: { early: 4, mid: 4, late: 3, eco: 2, mob: 3, def: 3, siege: 3 },
      comp: { arch: 0.25, cav: 0.5, inf: 0.25 },
      units: [['Cavalieri', 'heavyCav'], ['Balestrieri genovesi', 'archer']],
      plus: ['Commende con unità di altre nazioni', 'Cavalleria pesante d’élite', 'Pellegrini per l’oro'],
      minus: ['Economia più debole', 'Unità costose', 'Soffrono se perdono gli scambi presto'],
    },
    {
      id: 'lancaster', name: 'Casata di Lancaster', aliases: ['house of lancaster', 'lancaster', 'hol'],
      t: { early: 4, mid: 4, late: 3, eco: 5, mob: 3, def: 4, siege: 3 },
      comp: { arch: 0.45, cav: 0.25, inf: 0.3 },
      units: [['Yeomen', 'archer'], ['Hobelar', 'lightCav'], ['Demilancieri', 'heavyCav']],
      plus: ['Manieri che producono risorse', 'Economia solida e difese buone', 'Esercito completo'],
      minus: ['Manieri da proteggere', 'Pochi picchi improvvisi', 'Inizio meno aggressivo dei Francesi'],
    },
    {
      id: 'goldenhorde', name: 'Orda d’Oro', aliases: ['golden horde', 'goldenhorde', 'gol', 'orda'],
      t: { early: 4, mid: 4, late: 3, eco: 3, mob: 5, def: 1, siege: 3 },
      comp: { arch: 0.45, cav: 0.45, inf: 0.1 },
      units: [['Arcieri a cavallo', 'horseArcher'], ['Cavalleria pesante', 'heavyCav']],
      plus: ['Mobilità estrema', 'Molte unità per lotto', 'Raid su più fronti'],
      minus: ['Difese quasi assenti', 'Puniti da torri e mura', 'Faticano nelle partite statiche'],
    },
    {
      id: 'macedonian', name: 'Dinastia Macedone', aliases: ['macedonian dynasty', 'macedonian', 'mac', 'macedone'],
      t: { early: 3, mid: 4, late: 4, eco: 3, mob: 3, def: 4, siege: 4 },
      comp: { arch: 0.3, cav: 0.3, inf: 0.4 },
      units: [['Guardie variaghe', 'heavyInf'], ['Catafratti', 'heavyCav']],
      plus: ['Fanteria d’élite', 'Difese bizantine', 'Imperiale solido'],
      minus: ['Feudale non esplosiva', 'Economia da costruire', 'Esercito costoso'],
    },
    {
      id: 'sengoku', name: 'Daimyo Sengoku', aliases: ['sengoku daimyo', 'sengoku', 'sen'],
      t: { early: 4, mid: 4, late: 4, eco: 3, mob: 3, def: 3, siege: 4 },
      comp: { arch: 0.35, cav: 0.25, inf: 0.4 },
      units: [['Samurai', 'heavyInf'], ['Archibugieri', 'gunpowder']],
      plus: ['Clan con bonus diversi', 'Fanteria e polvere da sparo forti', 'Buona pressione in feudale'],
      minus: ['Unità care', 'Mobilità media', 'Economia meno forte dei Giapponesi'],
    },
    {
      id: 'tughlaq', name: 'Dinastia Tughlaq', aliases: ['tughlaq dynasty', 'tughlaq', 'tug'],
      t: { early: 3, mid: 3, late: 5, eco: 3, mob: 2, def: 4, siege: 3 },
      comp: { arch: 0.3, cav: 0.2, inf: 0.5 },
      units: [['Elefanti da guerra', 'elephant'], ['Fanteria pesante', 'heavyInf']],
      plus: ['Elefanti e fortificazioni', 'Imperiale devastante', 'Difese solide'],
      minus: ['Lenti', 'Feudale debole', 'Soffrono i raid veloci'],
    },
    // Civiltà per cui non ho un profilo affidabile: la durezza arriva solo dai dati reali di AoE4 World,
    // il piano usa consigli generici. Completa t/comp/units/plus/minus e togli `generic` quando li conosci.
    {
      id: 'vikings', name: 'Vichinghi', aliases: ['vikings', 'vik', 'vichinghi'], generic: true,
      t: { early: 3, mid: 3, late: 3, eco: 3, mob: 3, def: 3, siege: 3 },
      comp: { arch: 0.34, cav: 0.33, inf: 0.33 }, units: [], plus: [], minus: [],
    },
    {
      id: 'jin', name: 'Dinastia Jin', aliases: ['jin dynasty', 'jin', 'jindynasty'], generic: true,
      t: { early: 3, mid: 3, late: 3, eco: 3, mob: 3, def: 3, siege: 3 },
      comp: { arch: 0.34, cav: 0.33, inf: 0.33 }, units: [], plus: [], minus: [],
    },
    {
      id: 'scots', name: 'Scozzesi', aliases: ['scots', 'sco', 'scozzesi'], generic: true,
      t: { early: 3, mid: 3, late: 3, eco: 3, mob: 3, def: 3, siege: 3 },
      comp: { arch: 0.34, cav: 0.33, inf: 0.33 }, units: [], plus: [], minus: [],
    },
  ];

  // Identificativi usati dall'API di AoE4 World
  const API_ID = {
    english: 'english', french: 'french', hre: 'holy_roman_empire', rus: 'rus', mongols: 'mongols', chinese: 'chinese',
    delhi: 'delhi_sultanate', abbasid: 'abbasid_dynasty', ottomans: 'ottomans', malians: 'malians', byzantines: 'byzantines',
    japanese: 'japanese', ayyubids: 'ayyubids', jeanne: 'jeanne_darc', dragon: 'order_of_the_dragon', zhuxi: 'zhu_xis_legacy',
    templar: 'knights_templar', lancaster: 'house_of_lancaster', goldenhorde: 'golden_horde', macedonian: 'macedonian_dynasty',
    sengoku: 'sengoku_daimyo', tughlaq: 'tughlaq_dynasty', vikings: 'vikings', jin: 'jin_dynasty', scots: 'scots',
  };
  // Codici brevi usati da data.aoe4world.com (unità)
  const DATA_CODE = {
    abbasid: 'ab', ayyubids: 'ay', byzantines: 'by', chinese: 'ch', delhi: 'de', english: 'en', french: 'fr',
    goldenhorde: 'gol', lancaster: 'hl', hre: 'hr', japanese: 'ja', jeanne: 'je', jin: 'jin', templar: 'kt', malians: 'ma',
    macedonian: 'mac', mongols: 'mo', dragon: 'od', ottomans: 'ot', rus: 'ru', scots: 'sco', sengoku: 'sen', tughlaq: 'tug',
    vikings: 'vik', zhuxi: 'zx',
  };
  for (const c of CIVS) {
    c.api = API_ID[c.id];
    c.code = DATA_CODE[c.id];
  }

  // Sigle mostrate nei nodi dell'astrolabio
  const ABBR = {
    english: 'ING', french: 'FRA', hre: 'SRI', rus: 'RUS', mongols: 'MON', chinese: 'CIN', delhi: 'DEL', abbasid: 'ABB',
    ottomans: 'OTT', malians: 'MAL', byzantines: 'BIZ', japanese: 'GIA', ayyubids: 'AYY', jeanne: 'GDA', dragon: 'DRA',
    zhuxi: 'ZHU', templar: 'TEM', lancaster: 'LAN', goldenhorde: 'ORO', macedonian: 'MAC', sengoku: 'SEN', tughlaq: 'TUG',
    vikings: 'VIK', jin: 'JIN', scots: 'SCO',
  };
  for (const c of CIVS) c.abbr = ABBR[c.id] || c.name.slice(0, 3).toUpperCase();

  const byId = Object.fromEntries(CIVS.map((c) => [c.id, c]));

  const norm = (s) =>
    String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[’']/g, "'")
      .trim();

  // Riconosce la civiltà da un testo libero (campo "Civiltà" delle build, codici aoe4guides.com…).
  function findCiv(text) {
    const q = norm(text);
    if (!q) return null;
    for (const c of CIVS) if (norm(c.name) === q || c.aliases.some((a) => norm(a) === q)) return c;
    for (const c of CIVS) if (q.includes(norm(c.name)) || c.aliases.some((a) => a.length > 3 && q.includes(norm(a)))) return c;
    return null;
  }

  // ---------------------------------------------------------------------
  // Durezza: 0 (facilissimo) … 100 (durissimo), dal punto di vista di `me`
  // ---------------------------------------------------------------------

  // Vantaggio della classe riga sulla classe colonna (sasso-carta-forbice di base).
  const BEATS = { arch: { inf: 1 }, cav: { arch: 1 }, inf: { cav: 1 } };
  function compEdge(a, b) {
    let s = 0;
    for (const x of ['arch', 'cav', 'inf'])
      for (const y of ['arch', 'cav', 'inf']) s += (a.comp[x] || 0) * (b.comp[y] || 0) * ((BEATS[x]?.[y] || 0) - (BEATS[y]?.[x] || 0));
    return s; // circa -0.5 … +0.5
  }

  function rawHardness(me, them) {
    const d = (k) => them.t[k] - me.t[k];
    let s = 1.2 * d('early') + 1.0 * d('mid') + 0.9 * d('late') + 0.6 * d('eco') + 0.35 * d('siege');
    s += 0.5 * Math.max(0, them.t.mob - me.t.def) - 0.5 * Math.max(0, me.t.mob - them.t.def);
    s -= 3 * compEdge(me, them);
    return s;
  }

  const TIERS = [
    { key: 'easy', label: 'Favorevole', max: 40 },
    { key: 'even', label: 'Equilibrato', max: 54 },
    { key: 'hard', label: 'Difficile', max: 66 },
    { key: 'brutal', label: 'Molto difficile', max: 101 },
  ];

  // Il punteggio è in gran parte relativo agli altri duelli della stessa civiltà (così l'astrolabio
  // mostra davvero quali rivali sono più duri per te), con una quota del livello assoluto.
  const meanCache = new Map();
  function meanRaw(me) {
    if (!meanCache.has(me.id)) {
      const rivals = CIVS.filter((c) => c.id !== me.id && !c.generic);
      meanCache.set(me.id, rivals.reduce((a, c) => a + rawHardness(me, c), 0) / rivals.length);
    }
    return meanCache.get(me.id);
  }

  function hardness(me, them) {
    if (me.id === them.id) return 50;
    const r = rawHardness(me, them) - 0.6 * meanRaw(me);
    return Math.round(Math.max(3, Math.min(97, 50 + r * 13)));
  }
  const tierIndex = (score) => TIERS.findIndex((t) => score < t.max);

  // --- Dati reali (AoE4 World): win rate "ritirato" verso il 50% quando le partite sono poche,
  // così 3 vittorie su 4 non diventano un 75% da prendere sul serio.
  const PRIOR_GAMES = 50;
  const FEW_GAMES = 150;
  const WR_TIERS = [54, 46, 42]; // ≥54% Favorevole, ≥46% Equilibrato, ≥42% Difficile, sotto Molto difficile

  function realStats(me, them, stats) {
    const row = stats?.pairs?.[`${me.api}>${them.api}`];
    if (!row) return null;
    const [wins, games, duration] = row;
    const wr = ((wins + PRIOR_GAMES / 2) / (games + PRIOR_GAMES)) * 100;
    const tier = wr >= WR_TIERS[0] ? 0 : wr >= WR_TIERS[1] ? 1 : wr >= WR_TIERS[2] ? 2 : 3;
    return { wr, rawWr: (wins / games) * 100, games, duration, tier, few: games < FEW_GAMES };
  }

  // ---------------------------------------------------------------------
  // Piano
  // ---------------------------------------------------------------------

  const ADV = {
    early: 'Sei più forte in feudale: la prima finestra di attacco è tua.',
    mid: 'Nell’età dei castelli hai le carte migliori: cerca lo scontro decisivo lì.',
    late: 'In imperiale li superi: ogni minuto in più gioca a tuo favore.',
    eco: 'La tua economia rende di più: se la partita resta pari, li sorpassi.',
    mob: 'Sei più mobile: puoi colpire dove non sono e ritirarti prima che arrivino.',
    def: 'Difendi meglio: puoi permetterti un’economia avida dietro torri e mura.',
    siege: 'Hai assedio e polvere da sparo superiori: le loro fortificazioni cadono prima.',
  };
  const AVOID = {
    early: 'Non fare aperture avide (fast castle, doppio centro città) senza difese: la loro feudale ti punisce.',
    mid: 'Non accettare la grande battaglia in piena età dei castelli: è il loro momento.',
    late: 'Non trascinare la partita: in imperiale hanno strumenti migliori dei tuoi.',
    eco: 'Non giocare passivo lasciandoli boomare: in una gara economica pura perdi.',
    mob: 'Non lasciare villager scoperti lontano dai centri: arrivano i raid.',
    def: 'Non sbattere l’esercito contro le loro fortificazioni senza assedio.',
    siege: 'Non ammassare l’esercito in palla davanti al loro assedio: dividi e circonda.',
  };

  const STRONG_ONLY = { mob: 4, def: 4, siege: 4 };

  function pick(list, n) {
    return list.filter(Boolean).slice(0, n);
  }

  function plan(me, them) {
    if (me.generic || them.generic) return genericPlan(me, them);
    if (me.id === them.id) {
      return {
        mirror: true,
        doIt: [
          'Mirror: vince chi esegue meglio la stessa build. Scegli un piano e rispettalo.',
          `Punta sulla fase in cui la civiltà è più forte (${peakName(me)}) e arrivaci prima dell’avversario.`,
          'Esplora presto: capire se l’avversario è aggressivo o avido decide la tua risposta.',
        ],
        avoid: ['Non copiare la sua strategia in ritardo: rispondi, non inseguire.', ...me.minus.slice(0, 1).map((m) => `Ricorda il punto debole comune: ${lc(m)}.`)],
        edge: ['Il vantaggio sta nei dettagli: produzione continua, zero villager inattivi, upgrade al momento giusto.'],
        counters: me.units.map(([n, cls]) => ({ unit: n, answer: UNIT_COUNTERS[cls] })),
      };
    }

    const diff = Object.fromEntries(Object.keys(TRAITS).map((k) => [k, me.t[k] - them.t[k]]));
    // Mobilità, difese e assedio contano solo se sono un vero punto di forza (≥ 4), non solo "meno peggio"
    const strong = (c, k) => !(k in STRONG_ONLY) || c.t[k] >= STRONG_ONLY[k];
    const mine = Object.keys(diff).filter((k) => diff[k] >= 1 && strong(me, k)).sort((a, b) => diff[b] - diff[a]);
    const theirs = Object.keys(diff).filter((k) => diff[k] <= -1 && strong(them, k)).sort((a, b) => diff[a] - diff[b]);
    const edgeComp = compEdge(me, them);

    // --- Cosa fare: piano di gioco basato sulle tempistiche
    const doIt = [];
    if (diff.early >= 1) doIt.push(`Attacca in feudale: entra presto nella loro base e fai danni prima che arrivi il loro ${peakName(them).toLowerCase()}.`);
    else if (diff.early <= -1) doIt.push('Apertura sicura: palizzata o torre vicino alle risorse, scout a casa e primo esercito difensivo.');
    if (diff.late <= -1) doIt.push('Chiudi prima dell’imperiale: usa il tuo picco per prendere mappa, reliquie o un centro città.');
    else if (diff.late >= 1) doIt.push('Gioca per il lungo periodo: difendi, espanditi e porta la partita in imperiale.');
    if (them.t.eco >= me.t.eco && them.t.def <= 3 && me.t.mob >= 3) doIt.push('Nega il loro boom: raid costanti sui villager lontani dai centri città.');
    if (them.t.mob >= 4) doIt.push('Prepara le difese anti-raid: torri sulle risorse lontane e campane per i villager.');
    if (them.t.def <= 2 && me.t.siege >= 3) doIt.push('Le loro difese sono deboli: un attacco con assedio in età dei castelli può chiudere la partita.');
    if (doIt.length < 3 && them.units.length) doIt.push(`Organizza l’esercito per rispondere alle loro unità chiave: ${them.units.map((u) => u[0]).join(', ')}.`);

    // --- Cosa evitare
    const avoid = pick(theirs.map((k) => AVOID[k]), 3);
    if (edgeComp < -0.08) avoid.push(`Non insistere con la tua composizione standard: ${compWhy(them, me)}.`);
    if (!avoid.length && them.plus.length) avoid.push(`Non sottovalutarli: ${lc(them.plus[0])}.`);

    // --- Il tuo vantaggio
    const edge = pick(mine.map((k) => ADV[k]), 3);
    if (edgeComp > 0.08) edge.push(`Composizione a tuo favore: ${compWhy(me, them)}.`);
    if (them.minus.length) edge.push(`Sfrutta il loro punto debole: ${lc(them.minus[0])}.`);

    return {
      mirror: false,
      doIt: pick(doIt, 4),
      avoid: pick(avoid, 4),
      edge: pick(edge, 4),
      counters: them.units.map(([n, cls]) => ({ unit: n, answer: UNIT_COUNTERS[cls] })),
    };
  }

  // Una delle due civiltà non ha ancora un profilo: consigli validi in ogni matchup, niente confronti inventati.
  function genericPlan(me, them) {
    const who = them.generic ? them : me;
    const known = them.generic ? null : them;
    return {
      mirror: me.id === them.id,
      generic: true,
      doIt: [
        'Esplora presto la base avversaria: capisci se punta sulla pressione in feudale o su un boom economico.',
        'Produzione continua di villager e zero villager inattivi: nei matchup che conosci meno è il vantaggio più sicuro.',
        me.generic ? 'Scegli un piano chiaro (pressione o boom) e rispettalo.' : `Gioca sul picco della tua civiltà (${peakName(me)}) e arrivaci con l’esercito pronto.`,
      ],
      avoid: [
        'Non scoprirti con aperture avide finché non sai cosa sta facendo.',
        ...(known ? avoidFromProfile(known) : []),
      ],
      edge: [
        `Il profilo di ${who.name} non è ancora in HelperAGE: guarda il win rate reale e annota cosa funziona nelle tue partite.`,
        ...(known?.minus.length ? [`Sfrutta il loro punto debole: ${lc(known.minus[0])}.`] : []),
      ],
      counters: (known || { units: [] }).units.map(([n, cls]) => ({ unit: n, answer: UNIT_COUNTERS[cls] })),
    };
  }
  function avoidFromProfile(c) {
    return Object.keys(TRAITS)
      .filter((k) => c.t[k] >= 5)
      .slice(0, 2)
      .map((k) => AVOID[k]);
  }

  const CLASS_NAME = { arch: 'il tiro', cav: 'la cavalleria', inf: 'la fanteria' };
  // Spiega l'interazione di composizione più pesante in cui `a` batte `b`.
  function compWhy(a, b) {
    let best = null;
    for (const x of Object.keys(BEATS))
      for (const y of Object.keys(BEATS[x])) {
        const w = (a.comp[x] || 0) * (b.comp[y] || 0);
        if (!best || w > best.w) best = { x, y, w };
      }
    return `${CLASS_NAME[best.x]} di ${a.name} punisce ${CLASS_NAME[best.y]} di ${b.name}`;
  }

  function peakName(c) {
    return PHASES.reduce((best, p) => (c.t[p[0]] > c.t[best[0]] ? p : best), PHASES[0])[1];
  }
  const lc = (s) => s.charAt(0).toLowerCase() + s.slice(1);

  // Tutti i rivali di `meId` (mirror compreso) con punteggio e fascia, ordinati dal più difficile.
  // Con `stats` (dati di AoE4 World) la durezza è 100 − win rate; senza, è la stima del modello.
  function galaxy(meId, stats) {
    const me = byId[meId];
    if (!me) return [];
    return CIVS.map((c) => {
      const mirror = c.id === me.id;
      const real = mirror ? null : realStats(me, c, stats);
      if (real) return { civ: c, score: Math.round(100 - real.wr), tier: real.tier, mirror, real, source: 'data' };
      if (mirror) return { civ: c, score: 50, tier: 1, mirror, source: 'mirror' };
      if (me.generic || c.generic) return { civ: c, score: 50, tier: 1, mirror, source: 'none' };
      const score = hardness(me, c);
      return { civ: c, score, tier: tierIndex(score), mirror, source: 'model' };
    }).sort((a, b) => b.score - a.score);
  }

  return { CIVS, PHASES, TRAITS, TIERS, UNIT_COUNTERS, byId, findCiv, hardness, tierIndex, plan, galaxy, peakName, realStats };
});
