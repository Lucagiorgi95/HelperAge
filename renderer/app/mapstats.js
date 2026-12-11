// Mappe: calcoli sui dati reali di AoE4 World (nessuna stima inventata).
// Nessuna dipendenza dal DOM: espone la globale `MapStats` (e module.exports per i test).
// Usa Tiers.shrink e Tiers.FEW, così i win rate coincidono con quelli della Tier List.
//
// Dati in ingresso (come li restituisce src/aoe4world.js):
//   statistiche di una mappa → { civs: { [api]: { wins, games } } }
//   media della modalità     → { civs: { [api]: { wins, games } } }
//   mappe                    → [{ id, name, games, duration }]

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./tiers'));
  else root.MapStats = factory(root.Tiers);
})(typeof self !== 'undefined' ? self : this, function (Tiers) {
  const { shrink, FEW } = Tiers;
  // Partite "virtuali" con cui il win rate su una mappa viene avvicinato alla media della civiltà:
  // con pochi dati la differenza tende a 0 invece di esagerare un caso fortunato.
  const PRIOR = 50;

  const baseOf = (overall, api) => {
    const o = overall?.civs?.[api];
    return o && o.games > 0 ? shrink(o.wins, o.games) : null;
  };

  // Differenza (punti percentuali) tra il win rate sulla mappa e la media della civiltà nella modalità
  function delta(s, base) {
    if (base === null || !s || !(s.games > 0)) return null;
    return ((s.wins + (PRIOR * base) / 100) / (s.games + PRIOR)) * 100 - base;
  }

  // Civiltà su una mappa: win rate, differenza dalla propria media, quota delle partite giocate sulla mappa
  function civRows(mapStats, overall, civs) {
    const byApi = Object.fromEntries(civs.map((c) => [c.api, c]));
    const entries = Object.entries(mapStats?.civs || {}).filter(([api, s]) => byApi[api] && s.games > 0);
    const total = entries.reduce((a, [, s]) => a + s.games, 0);
    return entries.map(([api, s]) => {
      const base = baseOf(overall, api);
      return {
        civ: byApi[api],
        wr: shrink(s.wins, s.games),
        base,
        delta: delta(s, base),
        games: s.games,
        share: total ? (s.games / total) * 100 : 0,
        few: s.games < FEW,
      };
    });
  }

  // Ordinamenti: wr = più forti, delta = favorite dalla mappa, share = più giocate (null in fondo)
  const SORTS = ['delta', 'wr', 'share'];
  function sortRows(rows, by = 'delta') {
    const key = SORTS.includes(by) ? by : 'delta';
    return [...rows].sort((a, b) => (b[key] ?? -Infinity) - (a[key] ?? -Infinity) || b.wr - a.wr);
  }

  // Una civiltà su un elenco di mappe, dalla più favorevole alla meno favorevole.
  // statsById: { [mapId]: statistiche della mappa } (le mappe ancora da scaricare mancano)
  function civOnMaps(api, maps, statsById, overall) {
    const base = baseOf(overall, api);
    const rows = maps.map((map) => {
      const s = statsById[map.id]?.civs?.[api];
      if (!s || !(s.games > 0)) return { map, wr: null, delta: null, games: 0, few: true };
      return { map, wr: shrink(s.wins, s.games), delta: delta(s, base), games: s.games, few: s.games < FEW };
    });
    const score = (r) => r.delta ?? (r.wr === null ? -Infinity : r.wr - 50);
    return rows.sort((a, b) => score(b) - score(a));
  }

  // Durata tipica di una mappa rispetto alla media delle mappe dell'elenco (secondi)
  function durationVsPool(map, maps) {
    const ds = maps.map((m) => m.duration).filter((d) => d > 0);
    if (!(map?.duration > 0) || ds.length < 2) return null;
    const avg = ds.reduce((a, b) => a + b, 0) / ds.length;
    return { avg, diff: map.duration - avg };
  }

  return { PRIOR, SORTS, baseOf, delta, civRows, sortRows, civOnMaps, durationVsPool };
});
