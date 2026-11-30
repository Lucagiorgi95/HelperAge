// Dati della Tier List da AoE4 World (https://aoe4world.com), con cache locale.
// Regole d'uso dell'API: niente richieste superflue, cache locale, User-Agent che identifica l'app.
// Per questo: ogni dataset resta valido 24 h, "Aggiorna" non riscarica più di una volta ogni 10 minuti,
// e i dataset che richiedono più pagine (storia, età) le scaricano una alla volta con una pausa.

const fs = require('fs');

const SITE = 'https://aoe4world.com';
const DATA = 'https://data.aoe4world.com';
const MAX_AGE = 24 * 60 * 60 * 1000;
const MIN_REFRESH = 10 * 60 * 1000;
const PAUSE_MS = 400; // tra una pagina e l'altra nei dataset multi-pagina
const HISTORY_PATCHES = 6;

const MODES = ['rm_solo', 'rm_2v2', 'rm_3v3', 'rm_4v4'];
const RANK_LEVELS = ['', '≤silver', 'gold', 'platinum', '≥diamond', '≥conqueror'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

class Aoe4World {
  constructor(file, userAgent) {
    this.file = file;
    this.userAgent = userAgent;
    this.pending = new Map();
    try {
      this.cache = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      this.cache = {};
    }
  }

  save() {
    try {
      fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.cache));
      fs.renameSync(this.file + '.tmp', this.file);
    } catch {
      /* la cache è solo un'ottimizzazione */
    }
  }

  async request(url, as = 'json') {
    const res = await fetch(url, {
      headers: { 'User-Agent': this.userAgent, Accept: as === 'json' ? 'application/json' : 'text/html' },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return as === 'json' ? res.json() : res.text();
  }

  // Restituisce { fetchedAt, ...valore } dalla cache o scaricandolo con `load`; se il download fallisce
  // restituisce la copia salvata con `error`.
  async cached(key, load, force) {
    const hit = this.cache[key];
    const age = hit ? Date.now() - hit.fetchedAt : Infinity;
    if (hit && (age < MIN_REFRESH || (!force && age < MAX_AGE))) return hit;
    if (!this.pending.has(key)) {
      this.pending.set(
        key,
        load().finally(() => this.pending.delete(key))
      );
    }
    try {
      const value = await this.pending.get(key);
      this.cache[key] = { ...value, fetchedAt: Date.now() };
      this.save();
      return this.cache[key];
    } catch (e) {
      const error = 'Impossibile scaricare i dati da AoE4 World: ' + (e.message || e);
      return hit ? { ...hit, error } : { error };
    }
  }

  // ------------------------------------------------------------------
  // Win rate delle civiltà (1v1 o squadre)
  // ------------------------------------------------------------------

  async civStatsRaw(mode, rankLevel = '', patch = '') {
    const q = new URLSearchParams();
    if (rankLevel) q.set('rank_level', rankLevel); // vale anche per le classificate a squadre
    if (patch) q.set('patch', patch);
    const json = await this.request(`${SITE}/api/v0/stats/${mode}/civilizations${q.size ? '?' + q : ''}`);
    if (!Array.isArray(json?.data)) throw new Error('risposta inattesa');
    const civs = {};
    for (const e of json.data) {
      const id = String(e?.civilization || '');
      if (!id) continue;
      // win_rate = win_count / player_games_count (i mirror contano due giocatori nella stessa partita)
      const games = num(e.player_games_count) || num(e.games_count);
      civs[id] = {
        wins: games ? (num(e.win_rate) / 100) * games : 0,
        games,
        pick: num(e.pick_rate),
        duration: Math.round(num(e.duration_median)),
      };
    }
    if (!Object.keys(civs).length) throw new Error('nessun dato');
    return { mode, rankLevel, patch: String(json.patch || patch || ''), civs };
  }

  civs(mode = 'rm_solo', rankLevel = '', force = false) {
    if (!MODES.includes(mode)) mode = 'rm_solo';
    if (!RANK_LEVELS.includes(rankLevel)) rankLevel = '';
    return this.cached(`civs:${mode}:${rankLevel}`, () => this.civStatsRaw(mode, rankLevel), force);
  }

  // ------------------------------------------------------------------
  // Storia: elenco patch dalla pagina statistiche + win rate per ognuna delle ultime patch
  // ------------------------------------------------------------------

  async patchList() {
    const html = await this.request(`${SITE}/stats/rm_solo/civilizations`, 'text');
    const start = html.indexOf('name="patch"');
    const end = html.indexOf('</select>', start);
    if (start < 0 || end < 0) throw new Error('elenco patch non trovato');
    const out = [];
    const re = /<option[^>]*value="([^"]+)"[^>]*>([^<]+)<\/option>/g;
    let m;
    while ((m = re.exec(html.slice(start, end)))) {
      const value = m[1].trim();
      if (!/^[0-9,]+$/.test(value)) continue; // es. "any"
      const label = m[2].replace(/&amp;/g, '&').trim();
      out.push({ value, label, short: (label.match(/^(\d+\.\d+)/) || [, label.split(' ')[0]])[1], date: (label.match(/\(([^)]+)\)/) || [])[1] || '' });
    }
    if (!out.length) throw new Error('elenco patch vuoto');
    return out;
  }

  history(mode = 'rm_solo', rankLevel = '', force = false) {
    if (!MODES.includes(mode)) mode = 'rm_solo';
    if (!RANK_LEVELS.includes(rankLevel)) rankLevel = '';
    return this.cached(
      `history:${mode}:${rankLevel}`,
      async () => {
        const patches = (await this.patchList()).slice(0, HISTORY_PATCHES);
        // due patch con la stessa versione (es. 16.1.10056 e 16.1.9737): si distinguono con la build
        const dup = new Set(patches.map((p) => p.short).filter((s, i, a) => a.indexOf(s) !== i));
        for (const p of patches) if (dup.has(p.short)) p.short = p.label.split(/[\s-]/)[0];
        const rows = [];
        for (const p of patches) {
          try {
            const r = await this.civStatsRaw(mode, rankLevel, p.value);
            rows.push({ ...p, civs: r.civs });
          } catch {
            rows.push({ ...p, civs: {}, missing: true });
          }
          await sleep(PAUSE_MS);
        }
        if (!rows.some((r) => !r.missing)) throw new Error('nessuna patch disponibile');
        return { mode, rankLevel, patches: rows.reverse() }; // dalla più vecchia alla più recente
      },
      force
    );
  }

  // ------------------------------------------------------------------
  // Età: win rate per durata della partita, dalla pagina di ogni civiltà
  // ------------------------------------------------------------------

  async gameLengthOf(civ) {
    const html = await this.request(`${SITE}/stats/rm_solo/civilizations/${encodeURIComponent(civ)}`, 'text');
    const re = /<script[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/g;
    let m;
    while ((m = re.exec(html))) {
      let chart;
      try {
        chart = JSON.parse(m[1]);
      } catch {
        continue;
      }
      const labels = chart?.labels;
      const data = chart?.datasets?.[0]?.data;
      if (!Array.isArray(labels) || !Array.isArray(data) || !/mins/.test(labels[0] || '')) continue;
      return labels
        .map((l, i) => {
          const mm = String(l).match(/(\d+)\s*-\s*(\d+)\s*mins?\s*\(([\d,.]+)\s*games?\)/i);
          if (!mm) return null;
          return { from: +mm[1], to: +mm[2], games: +mm[3].replace(/[,.]/g, ''), wr: num(data[i]) };
        })
        .filter(Boolean);
    }
    throw new Error('grafico per durata non trovato');
  }

  ages(force = false) {
    return this.cached(
      'ages',
      async () => {
        const base = await this.civs('rm_solo', '', false);
        const ids = Object.keys(base.civs || {});
        if (!ids.length) throw new Error(base.error || 'elenco civiltà non disponibile');
        const civs = {};
        const failed = [];
        for (const id of ids) {
          try {
            civs[id] = await this.gameLengthOf(id);
          } catch {
            failed.push(id);
          }
          await sleep(PAUSE_MS);
        }
        if (!Object.keys(civs).length) throw new Error('nessuna pagina leggibile');
        return { civs, failed };
      },
      force
    );
  }

  // ------------------------------------------------------------------
  // Unità uniche: statistiche da data.aoe4world.com (ridotte all'essenziale)
  // ------------------------------------------------------------------

  units(force = false) {
    return this.cached(
      'units',
      async () => {
        const json = await this.request(`${DATA}/units/all-unified.json`);
        if (!Array.isArray(json?.data)) throw new Error('risposta inattesa');
        const units = json.data.map((u) => ({
          id: String(u.id),
          name: String(u.name || u.id),
          unique: !!u.unique,
          civs: Array.isArray(u.civs) ? u.civs.map(String) : [],
          minAge: num(u.minAge),
          classes: Array.isArray(u.classes) ? u.classes.map(String) : [],
          display: Array.isArray(u.displayClasses) ? u.displayClasses.map(String) : [],
          description: String(u.description || '').slice(0, 1500),
          variations: (u.variations || []).map((v) => ({
            age: num(v.age),
            civs: Array.isArray(v.civs) ? v.civs.map(String) : [],
            // l'unicità vale per variante: es. l'Arciere lungo è unico degli Inglesi ma i Bizantini lo assoldano
            unique: !!v.unique,
            cost: num(v.costs?.total),
            hp: num(v.hitpoints),
            speed: num(v.movement?.speed),
            // "speed" dell'arma = secondi tra un attacco e l'altro
            weapons: (v.weapons || [])
              .filter((w) => w && num(w.damage) > 0 && num(w.speed) > 0)
              .map((w) => ({ type: String(w.type || ''), dps: num(w.damage) / num(w.speed), range: num(w.range?.max) })),
          })),
        }));
        return { version: String(json.__version__ || ''), units };
      },
      force
    );
  }
}

module.exports = { Aoe4World, MODES, RANK_LEVELS };
