// Team Builder: affinità tra civiltà per duo e per ruolo, con i dati di AoE4 World.
// Nessuna dipendenza dal DOM: globale `Teams` (e module.exports per i test).
//
// Tutti i valori sono in punti di win rate:
//   forza      = win rate della civiltà nella modalità scelta (2v2, 3v3 o 4v4 classificato)
//   sinergia   = win rate della coppia nella stessa squadra (2v2) − media dei win rate 2v2 delle due civiltà;
//                attenuata quando le partite della coppia sono poche
//   ruolo      = quanto la civiltà rende nella fase di gioco del suo ruolo rispetto alla sua media (1v1 per
//                durata della partita): Fianco → partite brevi (pressione iniziale), Tasca → partite lunghe
//   indice     = media delle forze + media delle sinergie di ogni coppia + metà della media dei ruoli
// Per 3v3 e 4v4 AoE4 World non pubblica statistiche di squadra: si combinano le coppie (dati 2v2).

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Teams = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const FORMATS = {
    rm_2v2: { label: '2v2', roles: ['flank', 'pocket'] },
    rm_3v3: { label: '3v3', roles: ['flank', 'pocket', 'flank'] },
    rm_4v4: { label: '4v4', roles: ['flank', 'pocket', 'pocket', 'flank'] },
  };
  const ROLES = {
    flank: {
      label: 'Fianco',
      where: 'posizione esterna',
      hint: 'Le basi ai lati della squadra, le più vicine al nemico e le prime a essere attaccate. Servono civiltà forti nei primi minuti, capaci di difendersi e di fare pressione.',
    },
    pocket: {
      label: 'Tasca',
      where: 'posizione centrale',
      hint: 'Le basi al centro, protette dai compagni ai lati: hanno più tempo per svilupparsi. Servono civiltà che crescono bene e diventano forti nelle partite lunghe, per poi sostenere i fianchi.',
    },
  };

  const PRIOR = 50; // partite "virtuali" a metà vittorie per i win rate con pochi dati
  const SYN_DAMP = 150; // la sinergia pesa games/(games+150): con poche partite conta meno
  const ROLE_WEIGHT = 0.5;

  const shrink = (wins, games) => ((wins + PRIOR / 2) / (games + PRIOR)) * 100;
  const keyOf = (a, b) => [a, b].sort().join('|');

  // Win rate per durata 1v1 (ages di AoE4 World) → forza nelle partite brevi e lunghe rispetto alla media
  function phases(buckets) {
    if (!Array.isArray(buckets) || !buckets.length) return null;
    const band = (from, to) => {
      let w = 0;
      let g = 0;
      for (const b of buckets) {
        if (b.from >= from && b.from <= to) {
          g += b.games;
          w += (b.wr / 100) * b.games;
        }
      }
      return g ? { wr: shrink(w, g), games: g } : null;
    };
    const all = band(0, Infinity);
    const early = band(0, 14);
    const late = band(30, Infinity);
    if (!all) return null;
    return { all: all.wr, early: early?.wr ?? all.wr, late: late?.wr ?? all.wr };
  }

  // Prepara le tabelle per i calcoli: civs = elenco { id, api, name } (Matchups.CIVS)
  // data = { duos: teams(), civ2v2: civs(rm_2v2), civFmt: civs(formato), ages: ages() (facoltativo) }
  function model(civs, data) {
    const byId = Object.fromEntries(civs.map((c) => [c.id, c]));
    const wr = (stats, c) => {
      const s = stats?.civs?.[c.api];
      return s && s.games ? shrink(s.wins, s.games) : 50;
    };
    const strength = Object.fromEntries(civs.map((c) => [c.id, wr(data.civFmt, c)]));
    const base2 = Object.fromEntries(civs.map((c) => [c.id, wr(data.civ2v2, c)]));
    const phase = Object.fromEntries(civs.map((c) => [c.id, phases(data.ages?.civs?.[c.api])]));
    const duoCache = new Map();

    function duo(a, b) {
      const k = keyOf(a, b);
      if (duoCache.has(k)) return duoCache.get(k);
      const ca = byId[a];
      const cb = byId[b];
      const p = data.duos?.pairs?.[keyOf(ca.api, cb.api)];
      const expected = (base2[a] + base2[b]) / 2;
      let res;
      if (!p || !p.games) res = { a, b, games: 0, wr: null, expected, raw: 0, synergy: 0 };
      else {
        const pw = shrink(p.wins, p.games);
        const raw = pw - expected;
        res = { a, b, games: p.games, wr: pw, expected, raw, synergy: (raw * p.games) / (p.games + SYN_DAMP), duration: p.duration };
      }
      duoCache.set(k, res);
      return res;
    }

    function roleFit(id, role) {
      const ph = phase[id];
      if (!ph) return 0;
      return role === 'flank' ? ph.early - ph.all : ph.late - ph.all;
    }

    // slots: [{ civ: id | null, role }]
    function team(slots) {
      const m = slots.filter((s) => s.civ && byId[s.civ]);
      if (!m.length) return null;
      const str = m.reduce((s, x) => s + strength[x.civ], 0) / m.length;
      const pairs = [];
      for (let i = 0; i < m.length; i++) for (let j = i + 1; j < m.length; j++) pairs.push(duo(m[i].civ, m[j].civ));
      const syn = pairs.length ? pairs.reduce((s, p) => s + p.synergy, 0) / pairs.length : 0;
      const roles = m.map((x) => ({ civ: x.civ, role: x.role, fit: roleFit(x.civ, x.role) }));
      const role = roles.reduce((s, r) => s + r.fit, 0) / roles.length;
      return { strength: str, synergy: syn, role, index: str + syn + ROLE_WEIGHT * role, pairs, roles, members: m.length };
    }

    // Migliori civiltà per uno slot libero, dato il resto della squadra
    function suggest(slots, index, k = 8) {
      const current = team(slots);
      return civs
        .map((c) => {
          const next = slots.map((s, i) => (i === index ? { ...s, civ: c.id } : s));
          const t = team(next);
          const mates = slots.filter((s, i) => i !== index && s.civ).map((s) => duo(c.id, s.civ));
          return { civ: c, team: t, delta: current ? t.index - current.index : t.index, fit: roleFit(c.id, slots[index].role), mates };
        })
        .sort((a, b) => b.team.index - a.team.index)
        .slice(0, k);
    }

    // Completa gli slot liberi con la combinazione migliore di civiltà diverse (ricerca esaustiva)
    function complete(slots) {
      const free = slots.map((s, i) => (s.civ ? -1 : i)).filter((i) => i >= 0);
      if (!free.length) return slots;
      const used = new Set(slots.filter((s) => s.civ).map((s) => s.civ));
      const pool = civs.map((c) => c.id).filter((id) => !used.has(id));
      let best = null;
      const cur = slots.map((s) => ({ ...s }));
      const rec = (n, start) => {
        if (n === free.length) {
          const t = team(cur);
          if (!best || t.index > best.index) best = { index: t.index, civs: free.map((i) => cur[i].civ) };
          return;
        }
        for (const id of pool) {
          if (free.slice(0, n).some((i) => cur[i].civ === id)) continue;
          cur[free[n]].civ = id;
          rec(n + 1, start);
        }
        cur[free[n]].civ = null;
      };
      rec(0, 0);
      return slots.map((s, i) => (free.includes(i) ? { ...s, civ: best.civs[free.indexOf(i)] } : s));
    }

    // Coppie migliori (per sinergia), con un minimo di partite
    function bestDuos({ minGames = 150, withCiv = null, k = 15 } = {}) {
      const out = [];
      for (let i = 0; i < civs.length; i++)
        for (let j = i; j < civs.length; j++) {
          const a = civs[i].id;
          const b = civs[j].id;
          if (withCiv && a !== withCiv && b !== withCiv) continue;
          const d = duo(a, b);
          if (d.games >= minGames) out.push(d);
        }
      return out.sort((x, y) => y.synergy - x.synergy).slice(0, k);
    }

    return { byId, strength, base2, phase, duo, roleFit, team, suggest, complete, bestDuos };
  }

  return { FORMATS, ROLES, PRIOR, SYN_DAMP, ROLE_WEIGHT, shrink, keyOf, phases, model };
});
