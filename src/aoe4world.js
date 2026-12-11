// Tutti i dati di AoE4 World (https://aoe4world.com e data.aoe4world.com) usati dall'app, con una sola cache locale:
// matchup, civiltà, storia, età, unità, squadre e mappe.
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

const SAVE_DELAY = 1500; // più download ravvicinati → una sola scrittura della cache
const STALE_MS = 7 * MAX_AGE; // dati per mappa più vecchi di una settimana: si eliminano
const THUMB = 288; // lato massimo delle immagini delle mappe inviate all'interfaccia (le originali arrivano a 720 px)
// chiavi della cache in uso (le altre sono formati vecchi, es. "units", "units:v2" e "mapimg:<modalità>": si eliminano)
const KEYS = /^(matchups|civs|history|maps|pool|mapcivs|teams):|^mapimg:all$|^ages$|^units:v3$/;

// nativeImage di Electron per ridurre le immagini; fuori da Electron (test con node) require('electron') è una stringa
let nativeImage = null;
try {
  const e = require('electron');
  if (e && typeof e === 'object') nativeImage = e.nativeImage;
} catch {
  /* non in Electron */
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

class Aoe4World {
  constructor(file, userAgent) {
    this.file = file;
    this.userAgent = userAgent;
    this.pending = new Map();
    this.files = new Map(); // percorso → dataURL già letti da disco (icone e immagini)
    this.saveTimer = null;
    this.dirty = false;
    try {
      this.cache = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      this.cache = {};
    }
    if (!this.cache || typeof this.cache !== 'object') this.cache = {};
    // pulizia: formati vecchi e dati per mappa scaduti da tempo (la cache era arrivata a 2 MB, riscritta a ogni download)
    let pruned = false;
    for (const [k, v] of Object.entries(this.cache)) {
      const old = !(Date.now() - (v?.fetchedAt || 0) < STALE_MS);
      if (!KEYS.test(k) || (old && k.startsWith('mapcivs:'))) {
        delete this.cache[k];
        pruned = true;
      }
    }
    if (pruned) this.save();
  }

  // Scrittura ritardata e asincrona: non blocca il processo principale e raggruppa i download ravvicinati
  save() {
    this.dirty = true;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), SAVE_DELAY);
    this.saveTimer.unref?.();
  }

  async flush() {
    clearTimeout(this.saveTimer);
    if (!this.dirty) return;
    this.dirty = false;
    const tmp = this.file + '.tmp';
    try {
      await fs.promises.writeFile(tmp, JSON.stringify(this.cache));
      await fs.promises.rename(tmp, this.file);
    } catch {
      /* la cache è solo un'ottimizzazione */
    }
  }

  // All'uscita: scrive subito quello che è ancora in sospeso
  flushSync() {
    clearTimeout(this.saveTimer);
    if (!this.dirty) return;
    this.dirty = false;
    try {
      fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.cache));
      fs.renameSync(this.file + '.tmp', this.file);
    } catch {
      /* ignora */
    }
  }

  // File su disco → dataURL, letto una volta sola
  async dataUrl(file) {
    if (this.files.has(file)) return this.files.get(file);
    const ext = file.endsWith('.jpg') ? 'jpeg' : file.split('.').pop();
    const url = `data:image/${ext};base64,${(await fs.promises.readFile(file)).toString('base64')}`;
    this.files.set(file, url);
    return url;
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
      // la cache si aggiorna una volta sola anche se più richieste aspettano lo stesso download
      this.pending.set(
        key,
        load()
          .then((value) => {
            this.cache[key] = { ...value, fetchedAt: Date.now() };
            this.save();
            return this.cache[key];
          })
          .finally(() => this.pending.delete(key))
      );
    }
    try {
      return await this.pending.get(key);
    } catch (e) {
      const error = 'Impossibile scaricare i dati da AoE4 World: ' + (e.message || e);
      return hit ? { ...hit, error } : { error };
    }
  }

  // ------------------------------------------------------------------
  // Matchup ranked 1v1: { rankLevel, patch, civs, pairs: { "civ>altra": [vittorie, partite, durata mediana] } }
  // (i mirror non ci sono: valgono sempre il 50%)
  // ------------------------------------------------------------------

  async matchups(rankLevel = '', force = false) {
    if (!RANK_LEVELS.includes(rankLevel)) rankLevel = '';
    const res = await this.cached(
      `matchups:${rankLevel}`,
      async () => {
        const q = rankLevel ? `?rank_level=${encodeURIComponent(rankLevel)}` : '';
        const json = await this.request(`${SITE}/api/v0/stats/rm_solo/matchups${q}`);
        if (!Array.isArray(json?.data)) throw new Error('risposta inattesa');
        const pairs = {};
        const civs = new Set();
        for (const e of json.data) {
          const a = String(e?.civilization || '');
          const b = String(e?.other_civilization || '');
          const games = num(e?.games_count);
          if (!a || !b || a === b || games <= 0) continue;
          civs.add(a);
          civs.add(b);
          pairs[`${a}>${b}`] = [num(e.win_count), games, Math.round(num(e.duration_median))];
        }
        if (!Object.keys(pairs).length) throw new Error('nessun dato');
        return { rankLevel, patch: String(json.patch || ''), civs: [...civs].sort(), pairs };
      },
      force
    );
    return { rankLevel, ...res }; // anche un errore senza copia salvata dice a quale lega si riferisce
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

  // Versione 3 (chiave nuova a ogni cambio di formato: le copie salvate prima non hanno i campi nuovi):
  // icone ufficiali di unità e varianti (v3);
  // per ogni variante armatura, classi, costo e armi con danno, intervallo, gittata, colpi per attacco e
  // bonus contro le classi (usati dalla Counter Matrix per applicare le regole di combattimento).
  units(force = false) {
    return this.cached(
      'units:v3',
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
          icon: String(u.icon || ''),
          description: String(u.description || '').slice(0, 1500),
          variations: (u.variations || []).map((v) => ({
            age: num(v.age),
            civs: Array.isArray(v.civs) ? v.civs.map(String) : [],
            // l'unicità vale per variante: es. l'Arciere lungo è unico degli Inglesi ma i Bizantini lo assoldano
            unique: !!v.unique,
            icon: String(v.icon || ''), // l'icona cambia con l'età (segni dell'età in alto)
            cost: num(v.costs?.total),
            costs: Object.fromEntries(['food', 'wood', 'gold', 'stone', 'oliveoil', 'silver'].map((k) => [k, num(v.costs?.[k])]).filter(([, x]) => x)),
            pop: num(v.costs?.popcap),
            hp: num(v.hitpoints),
            speed: num(v.movement?.speed),
            armor: Object.fromEntries((v.armor || []).map((a) => [String(a.type), num(a.value)])),
            classes: Array.isArray(v.classes) ? v.classes.map(String) : [],
            // "speed" dell'arma = secondi tra un attacco e l'altro; burst = colpi (o frecce) per attacco
            weapons: (v.weapons || [])
              .filter((w) => w && num(w.damage) > 0 && num(w.speed) > 0)
              .map((w) => ({
                type: String(w.type || ''),
                name: String(w.name || ''),
                damage: num(w.damage),
                interval: num(w.speed),
                burst: num(w.burst?.count) || 1,
                dps: (num(w.damage) * (num(w.burst?.count) || 1)) / num(w.speed),
                range: num(w.range?.max),
                // bonus: +value contro i bersagli che hanno TUTTE le classi di almeno uno dei gruppi
                bonus: (w.modifiers || [])
                  .filter((m) => m?.effect === 'change' && Array.isArray(m.target?.class))
                  .map((m) => ({ groups: m.target.class.map((g) => (Array.isArray(g) ? g.map(String) : [String(g)])), value: num(m.value) })),
              })),
          })),
        }));
        return { version: String(json.__version__ || ''), units };
      },
      force
    );
  }

  // ------------------------------------------------------------------
  // Team Builder: win rate di ogni coppia di civiltà nella stessa squadra (2v2 classificato)
  // ------------------------------------------------------------------

  teams(force = false) {
    return this.cached(
      'teams:rm_2v2',
      async () => {
        const json = await this.request(`${SITE}/api/v0/stats/rm_2v2/teams`);
        if (!Array.isArray(json?.data)) throw new Error('risposta inattesa');
        const pairs = {};
        for (const e of json.data) {
          const civs = Array.isArray(e?.civilization) ? e.civilization.map(String) : [];
          const games = num(e.games_count);
          if (civs.length !== 2 || !games) continue;
          const key = [...civs].sort().join('|');
          // vittorie dal win rate pubblicato (coerente con le altre statistiche del sito)
          pairs[key] = { wins: (num(e.win_rate) / 100) * games, games, duration: Math.round(num(e.duration_median)) };
        }
        if (!Object.keys(pairs).length) throw new Error('nessuna coppia');
        return { patch: String(json.patch || ''), pairs };
      },
      force
    );
  }

  // Icone ufficiali delle unità (data.aoe4world.com/images/units/…): si scaricano solo quelle richieste,
  // una volta sola, e restano su disco. Restituisce { icons: { url: dataURL } }.
  async unitIcons(urls, dir) {
    const ok = [...new Set((Array.isArray(urls) ? urls : []).map(String))]
      .filter((u) => /^https:\/\/data\.aoe4world\.com\/images\/units\/[a-z0-9-]+\.(png|webp|jpg)$/.test(u))
      .slice(0, 400);
    await fs.promises.mkdir(dir, { recursive: true });
    const icons = {};
    for (const url of ok) {
      const file = `${dir}/${url.split('/').pop()}`;
      try {
        if (!this.files.has(file) && !fs.existsSync(file)) {
          const res = await fetch(url, { headers: { 'User-Agent': this.userAgent }, signal: AbortSignal.timeout(15000) });
          const type = res.headers.get('content-type') || '';
          if (!res.ok || !type.startsWith('image/')) continue;
          const buf = Buffer.from(await res.arrayBuffer());
          if (buf.length > 512 * 1024) continue;
          fs.writeFileSync(file, buf);
          await sleep(60);
        }
        icons[url] = await this.dataUrl(file);
      } catch {
        /* icona mancante: la matrice mostra le iniziali */
      }
    }
    return { icons };
  }

  // ------------------------------------------------------------------
  // Mappe: statistiche per mappa, pool classificato attuale, civiltà per mappa, immagini
  // ------------------------------------------------------------------

  // Statistiche di tutte le mappe giocate nelle patch attuali + pool (mappe delle ultime partite classificate)
  maps(mode = 'rm_solo', rankLevel = '', force = false) {
    if (!MODES.includes(mode)) mode = 'rm_solo';
    if (!RANK_LEVELS.includes(rankLevel)) rankLevel = '';
    return this.cached(
      `maps:${mode}:${rankLevel}`,
      async () => {
        const q = rankLevel ? `?rank_level=${encodeURIComponent(rankLevel)}` : '';
        const json = await this.request(`${SITE}/api/v0/stats/${mode}/maps${q}`);
        if (!Array.isArray(json?.data)) throw new Error('risposta inattesa');
        const maps = json.data
          .map((m) => ({
            id: num(m.map_id),
            name: String(m.map || ''),
            games: num(m.games_count),
            duration: Math.round(num(m.duration_median)),
            best: String(m.highest_win_rate_civilization || ''),
          }))
          .filter((m) => m.id && m.name);
        if (!maps.length) throw new Error('nessuna mappa');
        const pool = await this.pool(mode, force);
        return { mode, rankLevel, patch: String(json.patch || ''), maps, pool: pool.maps || null, poolAt: pool.fetchedAt || null, poolError: pool.error || null };
      },
      force
    );
  }

  // Pool classificato attuale: le mappe che compaiono nelle ultime 100 partite classificate della modalità
  pool(mode = 'rm_solo', force = false) {
    const leaderboard = mode === 'rm_solo' ? 'rm_1v1' : mode;
    return this.cached(
      `pool:${mode}`,
      async () => {
        const counts = {};
        let total = 0;
        for (const page of [1, 2]) {
          const json = await this.request(`${SITE}/api/v0/games?leaderboard=${leaderboard}&page=${page}`);
          for (const g of json?.games || []) {
            const id = num(g.map_id);
            if (!id) continue;
            counts[id] = counts[id] || { id, name: String(g.map || ''), games: 0 };
            counts[id].games++;
            total++;
          }
          if (page === 1) await sleep(PAUSE_MS);
        }
        if (!total) throw new Error('nessuna partita recente');
        return { maps: Object.values(counts).sort((a, b) => b.games - a.games), sample: total };
      },
      force
    );
  }

  // Win rate delle civiltà su una mappa
  mapCivs(mode = 'rm_solo', rankLevel = '', mapId = 0, force = false) {
    if (!MODES.includes(mode)) mode = 'rm_solo';
    if (!RANK_LEVELS.includes(rankLevel)) rankLevel = '';
    mapId = Math.floor(num(mapId));
    if (!mapId) return Promise.resolve({ error: 'Mappa non valida' });
    return this.cached(
      `mapcivs:${mode}:${rankLevel}:${mapId}`,
      async () => {
        const q = rankLevel ? `?rank_level=${encodeURIComponent(rankLevel)}` : '';
        const json = await this.request(`${SITE}/api/v0/stats/${mode}/maps/${mapId}${q}`);
        if (!Array.isArray(json?.data)) throw new Error('risposta inattesa');
        const civs = {};
        for (const e of json.data) {
          const id = String(e?.civilization || '');
          const games = num(e.player_games_count) || num(e.games_count);
          if (!id || !games) continue;
          civs[id] = { wins: (num(e.win_rate) / 100) * games, games, duration: Math.round(num(e.duration_median)) };
        }
        return { mode, rankLevel, mapId, map: String(json.map || ''), civs };
      },
      force
    );
  }

  // Win rate delle civiltà su più mappe (es. tutto il pool): una mappa alla volta, con una pausa
  // solo dopo quelle scaricate davvero (le altre arrivano dalla cache). Restituisce { maps: { [id]: dati } }.
  async mapCivsMany(mode = 'rm_solo', rankLevel = '', ids = [], force = false) {
    if (!MODES.includes(mode)) mode = 'rm_solo';
    if (!RANK_LEVELS.includes(rankLevel)) rankLevel = '';
    const list = [...new Set((Array.isArray(ids) ? ids : []).map((v) => Math.floor(num(v))).filter((v) => v > 0))].slice(0, 30);
    const maps = {};
    for (const id of list) {
      const hit = this.cache[`mapcivs:${mode}:${rankLevel}:${id}`];
      const age = hit ? Date.now() - hit.fetchedAt : Infinity;
      const download = age >= (force ? MIN_REFRESH : MAX_AGE);
      maps[id] = await this.mapCivs(mode, rankLevel, id, force);
      if (download) await sleep(PAUSE_MS);
    }
    return { maps };
  }

  // Immagini delle mappe, uguali in tutte le modalità. L'elenco (nome → URL) viene dalle pagine statistiche:
  // quella delle partite rapide 1v1 copre quasi tutte le mappe (anche quelle a squadre, che non hanno una pagina
  // propria), quella della classificata 1v1 il pool attuale. Si scaricano solo le immagini chieste (`names`),
  // una volta sola: poi restano su disco. Restituisce { images: { nome: dataURL } }.
  async mapImages(names, dir) {
    const index = await this.cached(
      'mapimg:all',
      async () => {
        const urls = {};
        const re = /<img[^>]*src="([^"]*\/assets\/maps\/[^"]+\.(?:png|jpg|webp))"[^>]*alt="([^"]+)"/g;
        const errors = [];
        for (const page of ['qm_1v1', 'rm_solo']) {
          try {
            const html = await this.request(`${SITE}/stats/${page}/maps`, 'text');
            let m;
            while ((m = re.exec(html))) urls[m[2].replace(/&#39;/g, "'").replace(/&amp;/g, '&')] = m[1].startsWith('//') ? 'https:' + m[1] : m[1];
          } catch (e) {
            errors.push(e.message || String(e));
          }
          await sleep(PAUSE_MS);
        }
        if (!Object.keys(urls).length) throw new Error(errors[0] || 'nessuna immagine trovata');
        return { urls };
      },
      false
    );
    const wanted = new Set((Array.isArray(names) ? names : []).map(String).slice(0, 100));
    const images = {};
    await fs.promises.mkdir(dir, { recursive: true });
    for (const [name, url] of Object.entries(index.urls || {})) {
      if (!wanted.has(name) || !/^https:\/\/static\.aoe4world\.com\//.test(url)) continue;
      const base = `${dir}/${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
      const file = base + url.match(/\.\w+$/)[0];
      const small = `${base}.thumb${THUMB}.png`;
      try {
        if (this.files.has(small)) {
          images[name] = this.files.get(small);
          continue;
        }
        if (!fs.existsSync(file)) {
          const res = await fetch(url, { headers: { 'User-Agent': this.userAgent }, signal: AbortSignal.timeout(20000) });
          const type = res.headers.get('content-type') || '';
          if (!res.ok || !type.startsWith('image/')) continue;
          const buf = Buffer.from(await res.arrayBuffer());
          if (buf.length > 2 * 1024 * 1024) continue;
          fs.writeFileSync(file, buf);
          await sleep(150);
        }
        // miniatura (una volta sola, poi da disco): l'interfaccia le mostra piccole, le originali pesano fino a 850 KB
        if (nativeImage && !fs.existsSync(small)) {
          const img = nativeImage.createFromBuffer(await fs.promises.readFile(file));
          const { width, height } = img.getSize();
          if (!img.isEmpty() && Math.max(width, height) > THUMB) {
            const r = img.resize(width >= height ? { width: THUMB, quality: 'better' } : { height: THUMB, quality: 'better' });
            await fs.promises.writeFile(small, r.toPNG());
          }
        }
        images[name] = await this.dataUrl(fs.existsSync(small) ? small : file);
      } catch {
        /* immagine mancante: la scheda usa un segnaposto */
      }
    }
    return { images, error: index.error };
  }
}

module.exports = { Aoe4World, MODES, RANK_LEVELS };
