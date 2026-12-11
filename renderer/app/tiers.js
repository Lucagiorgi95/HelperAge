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

  // Raggruppa per grado: { S: [...], A: [...], ... }
  const byGrade = (list) => Object.fromEntries(GRADES.map((g) => [g, list.filter((x) => x.grade === g)]));

  return { GRADES, WR_CUTS, AGES, FEW, gradeWr, shrink, civTier, ageTier, historyTier, byGrade };
});
