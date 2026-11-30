// Statistiche reali dei matchup da AoE4 World (https://aoe4world.com/api), ranked 1v1, patch correnti.
// Rispetta le regole d'uso dell'API: una sola richiesta per lega, cache locale di 24 h,
// User-Agent che identifica l'app. Senza rete si usa l'ultima copia salvata.

const fs = require('fs');

const API = 'https://aoe4world.com/api/v0/stats/rm_solo/matchups';
const MAX_AGE = 24 * 60 * 60 * 1000;
const MIN_REFRESH = 10 * 60 * 1000; // "Aggiorna ora" non chiama più spesso di così
const RANK_LEVELS = ['', '≤silver', 'gold', 'platinum', '≥diamond', '≥conqueror'];

class MatchupStats {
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

  // Restituisce { rankLevel, patch, fetchedAt, civs, pairs: { "civ>other": [vittorie, partite, durataMediana] }, error? }
  async get(rankLevel = '', force = false) {
    if (!RANK_LEVELS.includes(rankLevel)) rankLevel = '';
    const cached = this.cache[rankLevel];
    const age = cached ? Date.now() - cached.fetchedAt : Infinity;
    if (cached && (age < MIN_REFRESH || (!force && age < MAX_AGE))) return cached;

    if (!this.pending.has(rankLevel)) {
      this.pending.set(
        rankLevel,
        this.fetch(rankLevel).finally(() => this.pending.delete(rankLevel))
      );
    }
    try {
      const fresh = await this.pending.get(rankLevel);
      this.cache[rankLevel] = fresh;
      this.save();
      return fresh;
    } catch (e) {
      const error = 'Impossibile scaricare i dati da AoE4 World: ' + (e.message || e);
      return cached ? { ...cached, error } : { rankLevel, error };
    }
  }

  async fetch(rankLevel) {
    const url = rankLevel ? `${API}?rank_level=${encodeURIComponent(rankLevel)}` : API;
    const res = await fetch(url, {
      headers: { 'User-Agent': this.userAgent, Accept: 'application/json' },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (!Array.isArray(json?.data)) throw new Error('risposta inattesa');

    const pairs = {};
    const civs = new Set();
    for (const e of json.data) {
      const a = String(e?.civilization || '');
      const b = String(e?.other_civilization || '');
      const games = Number(e?.games_count) || 0;
      if (!a || !b || a === b || games <= 0) continue; // i mirror sono sempre 50%
      civs.add(a);
      civs.add(b);
      pairs[`${a}>${b}`] = [Number(e.win_count) || 0, games, Math.round(Number(e.duration_median) || 0)];
    }
    if (!Object.keys(pairs).length) throw new Error('nessun dato');
    return { rankLevel, patch: String(json.patch || ''), fetchedAt: Date.now(), civs: [...civs].sort(), pairs };
  }
}

module.exports = { MatchupStats, RANK_LEVELS };
