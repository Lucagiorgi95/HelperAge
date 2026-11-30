// Tier List: trasforma i dati grezzi di AoE4 World in gradi S/A/B/C/D.
// Nessuna dipendenza dal DOM: espone la globale `Tiers` (e module.exports per i test).
// Riceve le civiltà da Matchups.CIVS (campi id, name, api, code).

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Tiers = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const GRADES = ['S', 'A', 'B', 'C', 'D'];

  // Win rate ≥53% S, ≥51% A, ≥49% B, ≥47% C, sotto D
  const WR_CUTS = [53, 51, 49, 47];
  const gradeWr = (wr) => {
    const i = WR_CUTS.findIndex((c) => wr >= c);
    return GRADES[i < 0 ? 4 : i];
  };

  // Con poche partite il win rate viene avvicinato al 50% (50 partite "virtuali" a metà vittorie)
  const PRIOR = 50;
  const FEW = 150;
  const shrink = (wins, games) => ((wins + PRIOR / 2) / (games + PRIOR)) * 100;

  const byApi = (civs) => Object.fromEntries(civs.map((c) => [c.api, c]));
  const byCode = (civs) => Object.fromEntries(civs.map((c) => [c.code, c]));

  // ------------------------------------------------------------------
  // Civiltà (1v1 e squadre)
  // ------------------------------------------------------------------

  function civTier(stats, civs) {
    const map = byApi(civs);
    return Object.entries(stats?.civs || {})
      .filter(([api, s]) => map[api] && s.games > 0)
      .map(([api, s]) => {
        const wr = shrink(s.wins, s.games);
        return {
          civ: map[api],
          wr,
          rawWr: (s.wins / s.games) * 100,
          games: s.games,
          pick: s.pick,
          duration: s.duration,
          few: s.games < FEW,
          grade: gradeWr(wr),
        };
      })
      .sort((a, b) => b.wr - a.wr);
  }

  // Counter di una civiltà dai matchup 1v1: contro chi perde di più e contro chi vince di più
  function counters(civ, matchups, civs, n = 3) {
    const rows = civs
      .filter((o) => o.id !== civ.id)
      .map((o) => {
        const r = matchups?.pairs?.[`${civ.api}>${o.api}`];
        return r ? { civ: o, wr: shrink(r[0], r[1]), games: r[1] } : null;
      })
      .filter(Boolean)
      .sort((a, b) => a.wr - b.wr);
    return { weakVs: rows.slice(0, n), strongVs: rows.slice(-n).reverse() };
  }

  // ------------------------------------------------------------------
  // Età: win rate per durata della partita, raggruppato in tre fasi
  // ------------------------------------------------------------------

  const AGES = [
    { key: 'feudal', label: 'Feudale', hint: 'partite sotto i 15 minuti', from: 0, to: 14 },
    { key: 'castle', label: 'Castelli', hint: 'partite da 15 a 29 minuti', from: 15, to: 29 },
    { key: 'imperial', label: 'Imperiale', hint: 'partite da 30 minuti in su', from: 30, to: Infinity },
  ];

  function ageTier(data, civs) {
    const map = byApi(civs);
    const out = Object.fromEntries(AGES.map((a) => [a.key, []]));
    for (const [api, buckets] of Object.entries(data?.civs || {})) {
      const civ = map[api];
      if (!civ || !Array.isArray(buckets)) continue;
      for (const age of AGES) {
        let wins = 0;
        let games = 0;
        for (const b of buckets) {
          if (b.from >= age.from && b.from <= age.to) {
            games += b.games;
            wins += (b.wr / 100) * b.games;
          }
        }
        if (!games) continue;
        const wr = shrink(wins, games);
        out[age.key].push({ civ, wr, rawWr: (wins / games) * 100, games, few: games < FEW, grade: gradeWr(wr) });
      }
    }
    for (const k of Object.keys(out)) out[k].sort((a, b) => b.wr - a.wr);
    return out;
  }

  // ------------------------------------------------------------------
  // Storia: andamento del win rate nelle ultime patch
  // ------------------------------------------------------------------

  function historyTier(data, civs) {
    const patches = (data?.patches || []).filter((p) => !p.missing);
    if (!patches.length) return { patches: [], rows: [] };
    const rows = civs
      .map((civ) => {
        const series = patches.map((p) => {
          const s = p.civs?.[civ.api];
          return s && s.games ? { wr: shrink(s.wins, s.games), games: s.games } : null;
        });
        const last = series[series.length - 1];
        if (!last) return null;
        const prev = [...series].slice(0, -1).reverse().find(Boolean);
        return { civ, series, wr: last.wr, games: last.games, grade: gradeWr(last.wr), delta: prev ? last.wr - prev.wr : null, isNew: !prev };
      })
      .filter(Boolean)
      .sort((a, b) => b.wr - a.wr);
    return { patches: patches.map(({ civs: _c, ...p }) => p), rows };
  }

  // ------------------------------------------------------------------
  // Unità uniche: efficienza = vita × danno al secondo ÷ costo, confrontata con la mediana
  // delle unità standard (non uniche) della stessa età e dello stesso gruppo.
  // ------------------------------------------------------------------

  // rapporto con l'unità standard di riferimento (1 = alla pari): S ≥1,35 · A ≥1,12 · B ≥0,92 · C ≥0,75 · D sotto
  const UNIT_CUTS = [1.35, 1.12, 0.92, 0.75];
  const gradeRatio = (r) => {
    const i = UNIT_CUTS.findIndex((c) => r >= c);
    return GRADES[i < 0 ? 4 : i];
  };

  const isNaval = (u) => u.classes.some((x) => x === 'ship' || x === 'naval_unit' || x.startsWith('naval_'));
  const isSiege = (u) => u.classes.includes('siege');
  // Unità kamikaze (navi incendiarie/demolizione): il "danno al secondo" non ha senso
  const isSuicide = (u) => u.classes.some((x) => /fireship|demolition|incendiary_ship/.test(x));
  // Unità economiche (pescherecci, villager…): niente grado di combattimento
  const isEconomic = (u) =>
    u.display.some((d) => /worker|villager|gatherer|economic|fishing|trade/i.test(d)) ||
    u.classes.some((x) => /^(worker|villager|fishing_boat|trade_cart|trade_ship)$/.test(x));

  // Arma principale: la prima di mischia o a distanza (la torcia "fire" serve contro gli edifici, le cariche
  // sono armi secondarie); per le armi d'assedio vale anche il colpo d'assedio.
  function mainWeapon(u, v) {
    const ok = (w) => w.type === 'melee' || w.type === 'ranged' || (w.type === 'siege' && isSiege(u));
    return (v.weapons || []).find(ok) || null;
  }

  function unitGroup(u, v) {
    if (isNaval(u)) return 'naval';
    if (isSiege(u)) return 'siege';
    return mainWeapon(u, v)?.type === 'ranged' ? 'ranged' : 'melee';
  }
  const GROUP_LABEL = { melee: 'Mischia', ranged: 'Distanza', siege: 'Assedio', naval: 'Navale' };

  function eff(u, v) {
    if (isSuicide(u) || isEconomic(u)) return 0;
    const w = mainWeapon(u, v);
    // √(vita × danno al secondo) ÷ costo: cresce in modo lineare con la forza dell'unità
    return w && v.cost > 0 && v.hp > 0 ? Math.sqrt(v.hp * w.dps) / v.cost : 0;
  }
  const median = (a) => {
    const s = [...a].sort((x, y) => x - y);
    const m = s.length >> 1;
    return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0;
  };

  // "- Countered by Horsemen and Springald" → ["Horsemen", "Springald"]
  function describe(text) {
    const lines = String(text || '').split('\n').map((l) => l.trim());
    const plus = lines.filter((l) => l.startsWith('+')).map((l) => l.slice(1).trim());
    const minus = [];
    const counteredBy = [];
    for (const l of lines.filter((x) => x.startsWith('-')).map((x) => x.slice(1).trim())) {
      const m = l.match(/^countered by\s+(.+)$/i);
      if (m) counteredBy.push(...m[1].split(/,|\band\b|\bor\b/i).map((s) => s.trim()).filter(Boolean));
      else minus.push(l);
    }
    const summary = lines.find((l) => l && !/^[+-]/.test(l)) || '';
    return { summary, plus, minus, counteredBy };
  }

  // Classe di confronto: classe visualizzata + tipo d'arma (un ariete che colpisce edifici non si confronta
  // con un mangano che colpisce unità, anche se entrambi sono "Siege")
  const classKey = (u, v) => (u.classes.includes('ram') ? 'c:ram' : `c:${u.display[0]}|${mainWeapon(u, v)?.type || ''}`);

  // Un'unità è unica se lo è almeno una sua variante (l'API marca "unique" sull'unità solo se nessuna
  // civiltà la può avere come mercenaria). Le civiltà proprietarie sono quelle delle varianti uniche.
  const uniqueVariants = (u) => u.variations.filter((v) => v.unique);
  const isUniqueUnit = (u) => u.unique || uniqueVariants(u).length > 0;

  function unitTier(data, civs) {
    const codeMap = byCode(civs);
    const units = data?.units || [];
    // Riferimento = mediana delle unità standard (non uniche) della stessa classe (es. "Heavy Melee Cavalry"
    // → Cavaliere) e della stessa età; se in quell'età la classe non c'è si usa l'età più vicina,
    // e se la classe non esiste tra le standard si usa il gruppo largo (mischia, distanza, assedio, navale).
    // Ogni unità standard conta una volta sola, anche se ha una variante per ogni civiltà.
    const pool = {};
    for (const u of units) {
      if (isUniqueUnit(u)) continue;
      for (const v of u.variations) {
        const e = eff(u, v);
        if (!e) continue;
        for (const k of [classKey(u, v), `g:${unitGroup(u, v)}`]) {
          const byAge = (pool[k] ||= {});
          ((byAge[v.age] ||= {})[u.id] ||= []).push(e);
        }
      }
    }
    const ref = (key, age) => {
      const byAge = pool[key];
      if (!byAge) return 0;
      const ages = Object.keys(byAge).map(Number).sort((a, b) => Math.abs(a - age) - Math.abs(b - age) || b - a);
      if (!ages.length) return 0;
      return median(Object.values(byAge[ages[0]]).map(median));
    };
    const base = (u, v) => ref(classKey(u, v), v.age) || ref(`g:${unitGroup(u, v)}`, v.age);

    const graded = [];
    const support = [];
    for (const u of units) {
      if (!isUniqueUnit(u)) continue;
      const variants = uniqueVariants(u).length ? uniqueVariants(u) : u.variations;
      const codes = [...new Set(variants.flatMap((v) => (v.civs.length ? v.civs : u.civs)))];
      const owners = codes.map((c) => codeMap[c]).filter(Boolean);
      if (!owners.length) continue;
      const ratios = [];
      let group = null;
      let best = null;
      for (const v of variants) {
        const e = eff(u, v);
        const b = e ? base(u, v) : 0;
        if (!e || !b) continue;
        ratios.push(e / b);
        group = unitGroup(u, v);
        if (!best || v.age > best.age) {
          const w = mainWeapon(u, v);
          best = { age: v.age, cost: v.cost, hp: v.hp, speed: v.speed, dps: w.dps, range: w.range, weapon: w.type };
        }
      }
      const desc = describe(u.description);
      const item = { id: u.id, name: u.name, civs: owners, minAge: u.minAge, display: u.display, ...desc };
      if (!ratios.length) {
        support.push(item);
        continue;
      }
      // media geometrica: un'età anomala non domina il risultato
      const ratio = Math.exp(ratios.reduce((a, r) => a + Math.log(r), 0) / ratios.length);
      graded.push({ ...item, ratio, grade: gradeRatio(ratio), group, groupLabel: GROUP_LABEL[group], stats: best });
    }
    graded.sort((a, b) => b.ratio - a.ratio);
    support.sort((a, b) => a.name.localeCompare(b.name));
    return { graded, support };
  }

  // Raggruppa per grado: { S: [...], A: [...], ... }
  const byGrade = (list) => Object.fromEntries(GRADES.map((g) => [g, list.filter((x) => x.grade === g)]));

  return { GRADES, WR_CUTS, UNIT_CUTS, AGES, FEW, gradeWr, gradeRatio, shrink, civTier, counters, ageTier, historyTier, unitTier, describe, byGrade };
});
