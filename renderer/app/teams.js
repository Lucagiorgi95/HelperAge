// Team Builder: affinità tra civiltà per duo e per ruolo, con i dati di AoE4 World.
// Nessuna dipendenza dal DOM: globale `Teams` (e module.exports per i test).
//
// Tutti i valori sono in punti di win rate:
//   forza      = win rate della civiltà nella modalità scelta (2v2, 3v3 o 4v4 classificato)
//   sinergia   = win rate della coppia nella stessa squadra (2v2) − media dei win rate 2v2 delle due civiltà;
//                attenuata quando le partite della coppia sono poche
//   indice     = media delle forze + media delle sinergie di ogni coppia: solo dati misurati
//   ruolo      = STIMA, a parte: quanto la civiltà rende nella fase di gioco del suo ruolo rispetto alla sua media,
//                ricavato dalle partite 1v1 per durata (Fianco → partite brevi, Tasca → partite lunghe).
//                AoE4 World non pubblica dati per posizione: il ruolo non entra nell'indice, serve solo a
//                disporre nelle posizioni le civiltà già scelte dall'indice.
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

  const shrink = (wins, games) => ((wins + PRIOR / 2) / (games + PRIOR)) * 100;
  // stesso risultato di [a, b].sort().join('|') (confronto tra stringhe), senza creare array: si chiama molto spesso
  const keyOf = (a, b) => (b < a ? b + '|' + a : a + '|' + b);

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
      return { strength: str, synergy: syn, role, index: str + syn, pairs, roles, members: m.length };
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
        .sort((a, b) => b.team.index - a.team.index || b.fit - a.fit)
        .slice(0, k);
    }

    // Tabelle numeriche per la ricerca esaustiva di complete(): civiltà per indice, forza e sinergia delle coppie
    // (preparate una volta per modello, alla prima ricerca)
    let tables = null;
    function searchTables() {
      if (tables) return tables;
      const n = civs.length;
      const syn = new Float64Array(n * n);
      for (let i = 0; i < n; i++)
        for (let j = i; j < n; j++) syn[i * n + j] = syn[j * n + i] = duo(civs[i].id, civs[j].id).synergy;
      tables = { n, index: new Map(civs.map((c, i) => [c.id, i])), str: Float64Array.from(civs, (c) => strength[c.id]), syn };
      return tables;
    }

    // Completa gli slot liberi con la combinazione migliore di civiltà diverse (ricerca esaustiva sull'indice),
    // poi dispone le civiltà trovate nelle posizioni libere secondo il ruolo stimato (l'indice non cambia).
    // In 4v4 con quattro posizioni libere le squadre da provare sono centinaia di migliaia: l'indice di ognuna
    // si calcola sulle tabelle numeriche, senza creare oggetti, con le stesse operazioni e nello stesso ordine
    // di team() (risultato identico, e a parità vince la prima squadra trovata, come prima).
    function complete(slots) {
      const free = slots.map((s, i) => (s.civ ? -1 : i)).filter((i) => i >= 0);
      if (!free.length) return slots;
      const { n, index, str, syn } = searchTables();
      const used = new Set(slots.filter((s) => s.civ).map((s) => s.civ));
      const pool = civs.map((c, i) => (used.has(c.id) ? -1 : i)).filter((i) => i >= 0);
      // membri della squadra in ordine di posizione, come in team(): le civiltà fisse sconosciute non contano
      const members = slots.map((s, i) => i).filter((i) => !slots[i].civ || byId[slots[i].civ]);
      const M = members.length;
      const cur = new Int32Array(slots.length).fill(-1); // civiltà (indice) per posizione
      for (const i of members) if (slots[i].civ) cur[i] = index.get(slots[i].civ);
      const fit = slots.map((s) => civs.map((c) => roleFit(c.id, s.role))); // posizione → adattamento per civiltà
      const taken = new Uint8Array(n);
      const pairCount = (M * (M - 1)) / 2;
      let best = null;
      let bestIndex = 0;
      const rec = (k) => {
        if (k === free.length) {
          let s = 0;
          let sy = 0;
          for (let a = 0; a < M; a++) s += str[cur[members[a]]];
          for (let a = 0; a < M; a++) for (let b = a + 1; b < M; b++) sy += syn[cur[members[a]] * n + cur[members[b]]];
          const value = s / M + (pairCount ? sy / pairCount : 0);
          if (!best || value > bestIndex) {
            bestIndex = value;
            best = free.map((i) => cur[i]);
          }
          return;
        }
        const slot = free[k];
        for (const c of pool) {
          if (taken[c]) continue;
          taken[c] = 1;
          cur[slot] = c;
          rec(k + 1);
          taken[c] = 0;
        }
        cur[slot] = -1;
      };
      rec(0);
      if (!best) return slots; // meno civiltà disponibili che posizioni libere
      // disposizione: tra le permutazioni delle civiltà trovate, quella con il ruolo stimato migliore
      let order = best;
      let orderFit = -Infinity;
      const permute = (rest, acc) => {
        if (!rest.length) {
          const f = acc.reduce((t, c, k) => t + fit[free[k]][c], 0);
          if (f > orderFit) {
            orderFit = f;
            order = acc;
          }
          return;
        }
        rest.forEach((c, k) => permute([...rest.slice(0, k), ...rest.slice(k + 1)], [...acc, c]));
      };
      permute(best, []);
      return slots.map((s, i) => (free.includes(i) ? { ...s, civ: civs[order[free.indexOf(i)]].id } : s));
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

  return { FORMATS, ROLES, PRIOR, SYN_DAMP, shrink, keyOf, phases, model };
});
