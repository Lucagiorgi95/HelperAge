// Civiltà di AoE4 e matchup 1v1 dai dati reali di AoE4 World.
// Nessuna dipendenza dal DOM: espone la globale `Matchups` (e module.exports per i test).
//  - CIVS: elenco delle civiltà (id interno, nome italiano, alias per riconoscerle nei testi delle build,
//    identificativo dell'API di AoE4 World, codice di data.aoe4world.com, sigla)
//  - galaxy(): fascia di ogni matchup dal win rate reale
//  - plan(): piano del matchup costruito solo da dati (win rate e forza per fase), ogni frase cita il suo dato

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Matchups = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const CIVS = [
    { id: 'english', name: 'Inglesi', aliases: ['english', 'eng', 'inglese'] },
    { id: 'french', name: 'Francesi', aliases: ['french', 'fre', 'francese'] },
    { id: 'hre', name: 'Sacro Romano Impero', aliases: ['hre', 'holy roman empire', 'sacro romano'] },
    { id: 'rus', name: 'Rus', aliases: ['rus', 'russi'] },
    { id: 'mongols', name: 'Mongoli', aliases: ['mongols', 'mon', 'mongoli'] },
    { id: 'chinese', name: 'Cinesi', aliases: ['chinese', 'chi', 'cinesi', 'cinese'] },
    { id: 'delhi', name: 'Sultanato di Delhi', aliases: ['delhi', 'del', 'sultanato'] },
    { id: 'abbasid', name: 'Abbasidi', aliases: ['abbasid', 'abb', 'abbasidi', 'abbasid dynasty'] },
    { id: 'ottomans', name: 'Ottomani', aliases: ['ottomans', 'ott', 'ottomani'] },
    { id: 'malians', name: 'Maliani', aliases: ['malians', 'mal', 'maliani'] },
    { id: 'byzantines', name: 'Bizantini', aliases: ['byzantines', 'byz', 'bizantini'] },
    { id: 'japanese', name: 'Giapponesi', aliases: ['japanese', 'jap', 'giapponesi'] },
    { id: 'ayyubids', name: 'Ayyubidi', aliases: ['ayyubids', 'ayy', 'ayyubidi'] },
    { id: 'jeanne', name: 'Eredità di Giovanna d’Arco', aliases: ["jeanne d'arc", 'jeanne', 'jda', 'giovanna'] },
    { id: 'dragon', name: 'Ordine del Drago', aliases: ['order of the dragon', 'dragon', 'otd', 'drago'] },
    { id: 'zhuxi', name: 'Eredità di Zhu Xi', aliases: ["zhu xi's legacy", 'zhu xi', 'zxl', 'zhuxi'] },
    { id: 'templar', name: 'Cavalieri Templari', aliases: ['knights templar', 'templar', 'kte', 'templari'] },
    { id: 'lancaster', name: 'Casata di Lancaster', aliases: ['house of lancaster', 'lancaster', 'hol'] },
    { id: 'goldenhorde', name: 'Orda d’Oro', aliases: ['golden horde', 'goldenhorde', 'gol', 'orda'] },
    { id: 'macedonian', name: 'Dinastia Macedone', aliases: ['macedonian dynasty', 'macedonian', 'mac', 'macedone'] },
    { id: 'sengoku', name: 'Daimyo Sengoku', aliases: ['sengoku daimyo', 'sengoku', 'sen'] },
    { id: 'tughlaq', name: 'Dinastia Tughlaq', aliases: ['tughlaq dynasty', 'tughlaq', 'tug'] },
    { id: 'vikings', name: 'Vichinghi', aliases: ['vikings', 'vik', 'vichinghi'] },
    { id: 'jin', name: 'Dinastia Jin', aliases: ['jin dynasty', 'jin', 'jindynasty'] },
    { id: 'scots', name: 'Scozzesi', aliases: ['scots', 'sco', 'scozzesi'] },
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
  // Fasce dei matchup dai win rate reali (ranked 1v1)
  // ---------------------------------------------------------------------

  const TIERS = [
    { key: 'easy', label: 'Favorevole' },
    { key: 'even', label: 'Equilibrato' },
    { key: 'hard', label: 'Difficile' },
    { key: 'brutal', label: 'Molto difficile' },
  ];
  const EVEN = 1; // fascia neutra: mirror o matchup senza dati

  // Win rate "ritirato" verso il 50% quando le partite sono poche, così 3 vittorie su 4 non diventano un 75%
  const PRIOR_GAMES = 50;
  const FEW_GAMES = 150;
  const WR_TIERS = [54, 46, 42]; // ≥54% Favorevole, ≥46% Equilibrato, ≥42% Difficile, sotto Molto difficile

  function realStats(me, them, stats) {
    const row = stats?.pairs?.[`${me.api}>${them.api}`];
    if (!row) return null;
    const [wins, games, duration] = row;
    if (!(games > 0)) return null;
    const wr = ((wins + PRIOR_GAMES / 2) / (games + PRIOR_GAMES)) * 100;
    const tier = wr >= WR_TIERS[0] ? 0 : wr >= WR_TIERS[1] ? 1 : wr >= WR_TIERS[2] ? 2 : 3;
    return { wr, rawWr: (wins / games) * 100, games, duration, tier, few: games < FEW_GAMES };
  }

  // Tutti i rivali di `meId` (mirror compreso), dal più difficile. Senza dati il matchup resta nella fascia neutra.
  function galaxy(meId, stats) {
    const me = byId[meId];
    if (!me) return [];
    return CIVS.map((c) => {
      const mirror = c.id === me.id;
      const real = mirror ? null : realStats(me, c, stats);
      if (real) return { civ: c, score: Math.round(100 - real.wr), tier: real.tier, mirror, real, source: 'data' };
      return { civ: c, score: 50, tier: EVEN, mirror, source: mirror ? 'mirror' : 'none' };
    }).sort((a, b) => b.score - a.score);
  }

  // ---------------------------------------------------------------------
  // Piano del matchup, solo da dati.
  // phases: [{ key, label, hint, from, to, me: { wr, games } | null, them: … | null }]
  //   win rate per durata della partita di ciascuna civiltà contro tutte (Tiers.ageTier, dati di AoE4 World);
  //   from/to in minuti.
  // real: realStats() del matchup (o null).
  // ---------------------------------------------------------------------

  const GAP = 1.5; // punti di win rate oltre i quali una fase è davvero più tua (o loro)
  const f1 = (x) => x.toFixed(1).replace('.', ',') + '%';

  const DO = {
    feudal: (p, me, them) => `Cerca di decidere la partita entro 15 minuti: nelle partite brevi ${me.name} vince il ${f1(p.me.wr)}, ${them.name} il ${f1(p.them.wr)}.`,
    castle: (p, me, them) => `La tua fase è tra 15 e 29 minuti: lì ${me.name} vince il ${f1(p.me.wr)}, ${them.name} il ${f1(p.them.wr)}. Arrivaci con l'esercito pronto.`,
    imperial: (p, me, them) => `Porta la partita oltre i 30 minuti: nelle partite lunghe ${me.name} vince il ${f1(p.me.wr)}, ${them.name} il ${f1(p.them.wr)}.`,
  };
  const AVOID = {
    feudal: (p, me, them) => `Proteggiti nei primi 15 minuti: nelle partite brevi ${them.name} vince il ${f1(p.them.wr)}, ${me.name} il ${f1(p.me.wr)}.`,
    castle: (p, me, them) => `Evita la battaglia decisiva tra 15 e 29 minuti: lì ${them.name} vince il ${f1(p.them.wr)}, ${me.name} il ${f1(p.me.wr)}.`,
    imperial: (p, me, them) => `Non trascinare la partita oltre i 30 minuti: nelle partite lunghe ${them.name} vince il ${f1(p.them.wr)}, ${me.name} il ${f1(p.me.wr)}.`,
  };

  // Fase con il win rate più alto di una civiltà (side = 'me' | 'them'), null senza dati
  function peak(phases, side) {
    const known = phases.filter((p) => p[side]);
    return known.length ? known.reduce((a, b) => (b[side].wr > a[side].wr ? b : a)) : null;
  }

  function plan(me, them, { real = null, phases = [] } = {}) {
    const mirror = me.id === them.id;
    const tips = [];
    const both = phases.filter((p) => p.me && p.them).map((p) => ({ ...p, diff: p.me.wr - p.them.wr }));
    if (mirror) {
      tips.push({ kind: 'info', text: 'Mirror: stessa civiltà, nessuna fase di vantaggio. Decide chi esegue meglio la build.' });
    } else if (both.length) {
      const best = both.reduce((a, b) => (b.diff > a.diff ? b : a));
      const worst = both.reduce((a, b) => (b.diff < a.diff ? b : a));
      if (best.diff >= GAP && DO[best.key]) tips.push({ kind: 'do', text: DO[best.key](best, me, them) });
      if (worst.diff <= -GAP && AVOID[worst.key]) tips.push({ kind: 'avoid', text: AVOID[worst.key](worst, me, them) });
      if (best.diff < GAP && worst.diff > -GAP)
        tips.push({ kind: 'info', text: `In ogni fase le due civiltà rendono in modo simile (differenze sotto ${String(GAP).replace('.', ',')} punti): decide l'esecuzione.` });
    }
    if (real?.duration > 0) {
      const min = Math.round(real.duration / 60);
      const ph = phases.find((p) => min >= p.from && min <= p.to);
      tips.push({ kind: 'info', text: `Le partite ${me.name}–${them.name} durano in media ${min} min${ph ? ` (si decidono di solito in ${ph.label.toLowerCase()})` : ''}.` });
    }
    if (real?.few) tips.push({ kind: 'info', text: `Solo ${real.games} partite in questa lega: il win rate è indicativo.` });
    if (!real && !mirror) tips.push({ kind: 'info', text: 'AoE4 World non ha abbastanza partite di questo matchup nella lega scelta.' });
    return { mirror, tips, peak: { me: peak(phases, 'me'), them: peak(phases, 'them') } };
  }

  return { CIVS, TIERS, WR_TIERS, byId, findCiv, realStats, galaxy, plan };
});
