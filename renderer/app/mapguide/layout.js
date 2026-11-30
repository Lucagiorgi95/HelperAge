// Mappa interattiva — generatore della disposizione TIPICA di una mappa per un formato (1v1 … 4v4).
// Parte dal profilo (profiles.js) e produce un dataset conforme a schema.js: giocatori, terreno e risorse.
// È deterministico (stesso nome + formato = stessa mappa) e speculare: la squadra 2 è il riflesso della 1,
// così nessuna squadra è avvantaggiata. Non rappresenta una partita reale: il dataset ha estimated = true.
// UMD: globale `MGLayout`.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./resources'), require('./profiles'));
  else root.MGLayout = factory(root.MGResources, root.MGProfiles);
})(typeof self !== 'undefined' ? self : this, function (R, P) {
  // --- utilità -------------------------------------------------------------
  function hash(s) {
    let h = 2166136261;
    for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return h >>> 0;
  }
  function rng(seed) {
    let a = seed >>> 0 || 1;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const clamp = (v, lo = 0.03, hi = 0.97) => Math.min(hi, Math.max(lo, v));
  const pt = (x, y) => ({ x: r3(clamp(x)), y: r3(clamp(y)) });
  const mirror = (p) => ({ x: r3(1 - p.x), y: r3(1 - p.y) });
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'mappa';

  // --- acqua: un punto è bagnato? -------------------------------------------
  function inEllipse(p, t) {
    const a = ((t.angle || 0) * Math.PI) / 180;
    const dx = p.x - t.x;
    const dy = p.y - t.y;
    const u = dx * Math.cos(a) + dy * Math.sin(a);
    const v = -dx * Math.sin(a) + dy * Math.cos(a);
    return (u * u) / (t.rx * t.rx) + (v * v) / (t.ry * t.ry) <= 1;
  }
  function distToPolyline(p, pts) {
    let best = Infinity;
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1];
      const [bx, by] = pts[i];
      const l2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1e-9;
      const t = Math.max(0, Math.min(1, ((p.x - ax) * (bx - ax) + (p.y - ay) * (by - ay)) / l2));
      best = Math.min(best, Math.hypot(p.x - (ax + t * (bx - ax)), p.y - (ay + t * (by - ay))));
    }
    return best;
  }
  function wetness(terrain) {
    const seas = terrain.filter((t) => t.kind === 'water');
    const lands = terrain.filter((t) => t.kind === 'land');
    const rivers = terrain.filter((t) => t.kind === 'river');
    return (p, margin = 0.015) => {
      if (lands.some((t) => inEllipse(p, { ...t, rx: t.rx - margin, ry: t.ry - margin }))) return false;
      if (seas.some((t) => inEllipse(p, { ...t, rx: t.rx + margin, ry: t.ry + margin }))) return true;
      return rivers.some((t) => distToPolyline(p, t.points) < t.width / 2 + margin);
    };
  }

  // --- posizioni dei giocatori ------------------------------------------------
  // Squadra 1 vicino al vertice sinistro del rombo (x piccola, y grande), squadra 2 speculare.
  function teamPositions(k) {
    if (k === 1) return [{ x: 0.25, y: 0.75 }];
    const A = { x: 0.12, y: 0.52 };
    const B = { x: 0.48, y: 0.88 };
    return Array.from({ length: k }, (_, i) => {
      const t = (i + 0.5) / k;
      return { x: r3(A.x + (B.x - A.x) * t), y: r3(A.y + (B.y - A.y) * t) };
    });
  }

  // --- generatore ---------------------------------------------------------------
  function generate(mapName, format = '1v1') {
    if (!(format in R.FORMATS)) format = '1v1';
    const profile = P.get(mapName);
    const m = { gold: 1, stone: 1, wood: 1, hunt: 1, berries: 1, fish: 1, ...profile.mods };
    const k = R.FORMATS[format] / 2;
    const rndT = rng(hash(mapName)); // terreno: uguale in tutti i formati
    const rnd = rng(hash(mapName + '|' + format)); // risorse condivise
    const between = (a, b, r = rnd) => a + (b - a) * r();
    const terrain = [];
    const resources = [];
    const team1 = teamPositions(k);
    const players = [];
    team1.forEach((p, i) => {
      players.push({ team: 1, color: R.TEAM_COLORS[1][i], x: p.x, y: p.y });
      const q = mirror(p);
      players.push({ team: 2, color: R.TEAM_COLORS[2][i], x: q.x, y: q.y });
    });
    const allPlayers = players.map((p) => ({ x: p.x, y: p.y }));
    const farFromBases = (p, d) => allPlayers.every((b) => dist(b, p) >= d);

    // aggiunge un elemento e il suo speculare (o solo uno se è al centro esatto)
    const same = (a, b) => a.type === b.type && a.kind === b.kind && a.size === b.size && Math.abs(a.x - b.x) < 0.001 && Math.abs(a.y - b.y) < 0.001;
    const put = (item) => {
      if (!resources.some((r) => same(r, item))) resources.push(item);
    };
    const addPair = (item) => {
      put(item);
      put({ ...item, ...mirror(item) });
    };
    const addTerrainPair = (t) => {
      terrain.push(t);
      if (t.points) terrain.push({ ...t, points: t.points.map(([x, y]) => [r3(1 - x), r3(1 - y)]) });
      else if (Math.abs(t.x - 0.5) > 0.001 || Math.abs(t.y - 0.5) > 0.001) terrain.push({ ...t, x: r3(1 - t.x), y: r3(1 - t.y) });
    };
    // punto sulla "linea di mezzo" tra le squadre (diagonale x = y) spostato di d in perpendicolare
    const midLine = (u, d) => pt(u + d, u - d);

    // ---------------- terreno e risorse speciali dalle caratteristiche ----------------
    const extraFood = [];
    for (const f of profile.features) {
      if (f.kind === 'river') {
        const pts = [];
        const wave = f.wave || 0;
        for (let i = 0; i <= 10; i++) {
          const u = i / 10;
          const d = wave * Math.sin(u * Math.PI * 4); // dispari rispetto a u = 0,5 → fiume speculare
          pts.push([r3(Math.min(1, Math.max(0, u + d))), r3(Math.min(1, Math.max(0, u - d)))]);
        }
        terrain.push({ kind: 'river', points: pts, width: f.width });
        for (const u of [0.2, 0.38, 0.62, 0.8]) extraFood.push({ kind: 'fish', at: () => pt(u + wave * Math.sin(u * Math.PI * 4), u - wave * Math.sin(u * Math.PI * 4)), wet: true, count: 4 });
      } else if (f.kind === 'lanes') {
        for (const c of [-0.3, 0, 0.3]) {
          const pts = [];
          for (let i = 0; i <= 10; i++) {
            const u = i / 10;
            const x = u + c / 2;
            const y = u - c / 2;
            if (x >= 0 && x <= 1 && y >= 0 && y <= 1) pts.push([r3(x), r3(y)]);
          }
          if (pts.length >= 2) terrain.push({ kind: 'river', points: pts, width: 0.05 });
        }
        for (const [u, c] of [[0.3, 0], [0.7, 0], [0.45, 0.3], [0.6, -0.3]]) extraFood.push({ kind: 'fish', at: () => pt(u + c / 2, u - c / 2), wet: true, count: 4 });
      } else if (f.kind === 'sea') {
        terrain.push({ kind: 'water', x: 0.5, y: 0.5, rx: 0.5, ry: 0.13, angle: 45 });
        for (const u of [0.28, 0.42, 0.58, 0.72]) extraFood.push({ kind: 'fish', at: () => midLine(u, 0), wet: true, count: 5 });
      } else if (f.kind === 'lake') {
        terrain.push({ kind: 'water', x: 0.5, y: 0.5, rx: 0.17, ry: 0.11, angle: 45 });
        for (const [u, d] of [[0.42, 0.02], [0.58, -0.02], [0.5, 0.05], [0.5, -0.05]]) extraFood.push({ kind: 'fish', at: () => midLine(u, d), wet: true, count: 4 });
      } else if (f.kind === 'ocean') {
        terrain.push({ kind: 'water', x: 0.5, y: 0.5, rx: 0.75, ry: 0.75 });
        terrain.push({ kind: 'land', x: 0.5, y: 0.5, rx: 0.45, ry: 0.45 });
        for (const a of [0.3, 1.3, 2.4]) extraFood.push({ kind: 'fish', at: () => pt(0.5 + Math.cos(a) * 0.49, 0.5 + Math.sin(a) * 0.49), wet: true, count: 5 });
      } else if (f.kind === 'islands') {
        terrain.push({ kind: 'water', x: 0.5, y: 0.5, rx: 0.75, ry: 0.75 });
        const r = k === 1 ? 0.19 : k === 2 ? 0.13 : 0.1;
        for (const p of allPlayers) terrain.push({ kind: 'land', x: p.x, y: p.y, rx: r, ry: r * 0.85 });
        terrain.push({ kind: 'land', x: 0.5, y: 0.5, rx: 0.1, ry: 0.08 });
        addTerrainPair({ kind: 'land', x: 0.32, y: 0.3, rx: 0.07, ry: 0.06 });
        for (const [u, d] of [[0.25, 0.2], [0.4, -0.15], [0.62, 0.12]]) extraFood.push({ kind: 'fish', at: () => midLine(u, d), wet: true, count: 5 });
      } else if (f.kind === 'ponds') {
        for (let i = 0; i < f.pairs; i++) {
          let p;
          for (let t = 0; t < 30; t++) {
            p = pt(between(0.1, 0.9, rndT), between(0.1, 0.9, rndT));
            // lontano dalle basi, dal centro e da colline/montagne già disegnate
            const clear = terrain.filter((x) => x.kind === 'hill').every((h) => dist(h, p) > Math.max(h.rx, h.ry) + 0.09);
            if (farFromBases(p, 0.14) && dist(p, { x: 0.5, y: 0.5 }) > 0.08 && clear) break;
          }
          const pond = { kind: 'water', x: p.x, y: p.y, rx: r3(between(0.04, 0.06, rndT)), ry: r3(between(0.03, 0.05, rndT)), angle: Math.round(between(0, 180, rndT)) };
          addTerrainPair(pond);
          extraFood.push({ kind: 'fish', at: () => ({ x: p.x, y: p.y }), wet: true, count: 2, pair: true });
        }
      } else if (f.kind === 'marsh') {
        for (let i = 0; i < f.pairs; i++) {
          let p;
          for (let t = 0; t < 30; t++) {
            p = pt(between(0.08, 0.92, rndT), between(0.08, 0.92, rndT));
            if (farFromBases(p, 0.12)) break;
          }
          addTerrainPair({ kind: 'marsh', x: p.x, y: p.y, rx: r3(between(0.05, 0.08, rndT)), ry: r3(between(0.035, 0.06, rndT)), angle: Math.round(between(0, 180, rndT)) });
        }
      } else if (f.kind === 'hills' || f.kind === 'hill-center' || f.kind === 'mountain') {
        if (f.kind === 'hill-center') terrain.push({ kind: 'hill', x: 0.5, y: 0.5, rx: 0.15, ry: 0.15 });
        if (f.kind === 'mountain') {
          terrain.push({ kind: 'hill', x: 0.5, y: 0.5, rx: 0.17, ry: 0.14, angle: 45 });
          terrain.push({ kind: 'cliff', points: arc(0.5, 0.5, 0.19, 200, 320) });
          terrain.push({ kind: 'cliff', points: arc(0.5, 0.5, 0.19, 20, 140) });
        }
        if (f.kind === 'hill-center' || f.kind === 'mountain') {
          addPair({ type: 'gold', size: 'normal', ...midLine(0.44, 0.04) });
          addPair({ type: 'relic', ...midLine(0.42, -0.05) });
        }
        for (let i = 0; i < (f.pairs || 0); i++) {
          let p;
          for (let t = 0; t < 30; t++) {
            p = pt(between(0.1, 0.9, rndT), between(0.1, 0.9, rndT));
            if (farFromBases(p, 0.13) && terrain.filter((x) => x.kind === 'hill').every((h) => dist(h, p) > 0.16)) break;
          }
          const hill = { kind: 'hill', x: p.x, y: p.y, rx: r3(between(0.06, 0.09, rndT)), ry: r3(between(0.05, 0.08, rndT)), angle: Math.round(between(0, 180, rndT)) };
          addTerrainPair(hill);
          if (f.gold) addPair({ type: 'gold', size: 'normal', x: p.x, y: p.y });
        }
      } else if (f.kind === 'pit') {
        for (const [a, b] of [[10, 80], [100, 170], [190, 260], [280, 350]]) terrain.push({ kind: 'cliff', points: arc(0.5, 0.5, 0.15, a, b) });
        if (f.gold) {
          for (const a of [0, 90, 180, 270]) {
            const rad = (a * Math.PI) / 180;
            resources.push({ type: 'gold', size: 'normal', ...pt(0.5 + Math.cos(rad) * 0.06, 0.5 + Math.sin(rad) * 0.06) });
          }
          for (const a of [45, 135, 225, 315]) {
            const rad = (a * Math.PI) / 180;
            resources.push({ type: 'gold', size: 'small', ...pt(0.5 + Math.cos(rad) * 0.1, 0.5 + Math.sin(rad) * 0.1) });
          }
        } else {
          resources.push({ type: 'stone', size: 'normal', ...pt(0.46, 0.5) }, { type: 'stone', size: 'normal', ...pt(0.54, 0.5) });
          addPair({ type: 'relic', ...midLine(0.47, 0.06) });
        }
      } else if (f.kind === 'clearing') {
        for (const [a, b] of [[15, 75], [105, 165], [195, 255], [285, 345]]) terrain.push({ kind: 'cliff', points: arc(0.5, 0.5, 0.3, a, b) });
        for (const a of [45, 135, 225, 315]) {
          const rad = (a * Math.PI) / 180;
          resources.push({ type: 'wood', count: Math.round(70 * m.wood), ...pt(0.5 + Math.cos(rad) * 0.36, 0.5 + Math.sin(rad) * 0.36) });
        }
        resources.push({ type: 'gold', size: 'normal', ...pt(0.5, 0.44) }, { type: 'gold', size: 'normal', ...pt(0.5, 0.56) });
      } else if (f.kind === 'cliffs') {
        for (let i = 0; i < f.pairs; i++) {
          let p;
          for (let t = 0; t < 30; t++) {
            p = pt(between(0.12, 0.88, rndT), between(0.12, 0.88, rndT));
            if (farFromBases(p, 0.16)) break;
          }
          const pts = [[p.x, p.y]];
          let ang = between(0, Math.PI * 2, rndT);
          for (let s = 0; s < 4; s++) {
            ang += between(-0.6, 0.6, rndT);
            const [lx, ly] = pts[pts.length - 1];
            pts.push([r3(clamp(lx + Math.cos(ang) * 0.06, 0.02, 0.98)), r3(clamp(ly + Math.sin(ang) * 0.06, 0.02, 0.98))]);
          }
          addTerrainPair({ kind: 'cliff', points: pts });
        }
      } else if (f.kind === 'fangs') {
        addTerrainPair({ kind: 'cliff', points: [[0.02, 0.02], [0.12, 0.16], [0.2, 0.26], [0.3, 0.33], [0.36, 0.36]] });
        addTerrainPair({ kind: 'cliff', points: [[0.5, 0.02], [0.5, 0.12], [0.47, 0.22], [0.42, 0.28]] });
        addTerrainPair({ kind: 'cliff', points: [[0.02, 0.5], [0.12, 0.5], [0.22, 0.47], [0.28, 0.42]] });
      } else if (f.kind === 'forest') {
        for (let i = 0; i < f.pairs; i++) {
          let p;
          for (let t = 0; t < 30; t++) {
            p = pt(between(0.06, 0.94, rndT), between(0.06, 0.94, rndT));
            if (farFromBases(p, 0.15)) break;
          }
          addPair({ type: 'wood', count: Math.round(between(60, 110, rndT)), ...p });
        }
      } else if (f.kind === 'flank') {
        for (const [x, y, c] of [[0.08, 0.08, 120], [0.2, 0.06, 80], [0.06, 0.22, 80], [0.3, 0.12, 60], [0.12, 0.32, 60]]) addPair({ type: 'wood', count: Math.round(c * m.wood), ...pt(x, y) });
      }
    }
    const wet = wetness(terrain);

    // Porta un punto sulla terra ferma, avvicinandolo all'ancora (la base) se cade in acqua
    const toLand = (p, anchor) => {
      if (!wet(p)) return p;
      for (let t = 0.85; t >= 0; t -= 0.15) {
        const q = pt(anchor.x + (p.x - anchor.x) * t, anchor.y + (p.y - anchor.y) * t);
        if (!wet(q)) return q;
      }
      return pt(anchor.x, anchor.y);
    };

    // ---------------- kit di ogni giocatore (squadra 1, poi specchiato) ----------------
    const islands = profile.features.some((f) => f.kind === 'islands');
    const s = (islands ? 0.6 : 1) * (k === 1 ? 1 : k === 2 ? 0.7 : k === 3 ? 0.56 : 0.48);
    const SMALL_GOLD = [[0.2, 0.2], [-0.2, -0.2], [0.15, -0.15], [-0.1, -0.3], [0.32, 0.02], [-0.3, 0.05]];
    const SMALL_STONE = [[0.3, 0.1], [-0.17, 0.17], [0.05, -0.32]];
    for (const p of team1) {
      const at = (dx, dy) => toLand(pt(p.x + dx * s, p.y + dy * s), p);
      const kit = [
        { type: 'gold', size: 'normal', ...at(0.05, 0.12) },
        { type: 'stone', size: 'normal', ...at(-0.12, -0.05) },
        ...SMALL_GOLD.slice(0, Math.max(0, Math.round(4 * m.gold))).map(([dx, dy]) => ({ type: 'gold', size: 'small', ...at(dx, dy) })),
        ...SMALL_STONE.slice(0, Math.max(0, Math.round(2 * m.stone))).map(([dx, dy]) => ({ type: 'stone', size: 'small', ...at(dx, dy) })),
        { type: 'food', kind: 'berries', count: Math.max(1, Math.round(8 * m.berries)), ...at(0.08, -0.07) },
        { type: 'food', kind: 'sheep', count: 4, ...at(-0.07, 0.05) },
        { type: 'food', kind: 'sheep', count: 4, ...at(0.15, 0.03) },
        { type: 'food', kind: 'deer', count: Math.max(1, Math.round(5 * m.hunt)), ...at(-0.19, -0.42) },
        { type: 'food', kind: 'deer', count: Math.max(1, Math.round(5 * m.hunt)), ...at(0.35, 0.19) },
        ...(m.hunt >= 0.6 ? [{ type: 'food', kind: 'boar', count: 1, ...at(0.23, -0.05) }] : []),
        { type: 'wood', count: Math.max(5, Math.round(60 * m.wood)), ...at(-0.2, 0.2) },
        { type: 'wood', count: Math.max(5, Math.round(45 * m.wood)), ...at(0.1, -0.25) },
        { type: 'wood', count: Math.max(5, Math.round(50 * m.wood)), ...at(-0.23, -0.52) },
        { type: 'wood', count: Math.max(5, Math.round(40 * m.wood)), ...at(0.42, 0.22) },
      ];
      for (const it of kit) addPair(it);
    }

    // ---------------- risorse condivise (sempre a coppie speculari) ----------------
    const spot = (minBase, opts = {}) => {
      for (let t = 0; t < 60; t++) {
        const p = opts.mid ? midLine(between(0.15, 0.85), between(-0.14, 0.14)) : pt(between(0.06, 0.94), between(0.06, 0.94));
        if (farFromBases(p, minBase) && !wet(p) && resources.every((r) => dist(r, p) > 0.035)) return p;
      }
      return null;
    };
    // pesce nelle acque del profilo
    for (const f of extraFood) {
      const p = f.at();
      addPair({ type: 'food', kind: 'fish', count: Math.max(1, Math.round(f.count * m.fish)), x: p.x, y: p.y });
    }
    // reliquie (pari = coppie; dispari = una al centro)
    const relics = m.relics ?? (k === 1 ? 4 : 4 + k);
    const placedRelics = resources.filter((r) => r.type === 'relic').length;
    let left = Math.max(0, relics - placedRelics);
    if (left % 2 === 1 && !wet({ x: 0.5, y: 0.5 }) && !resources.some((r) => dist(r, { x: 0.5, y: 0.5 }) < 0.03)) {
      resources.push({ type: 'relic', x: 0.5, y: 0.5 });
      left--;
    }
    for (; left >= 2; left -= 2) {
      const p = spot(0.16, { mid: true }) || spot(0.12);
      if (p) addPair({ type: 'relic', ...p });
    }
    // siti sacri: centro (se asciutto e libero) + una coppia sulla linea di mezzo
    const sacred = m.sacred ?? 3;
    if (sacred % 2 === 1) {
      const free = !wet({ x: 0.5, y: 0.5 }) && !resources.some((r) => dist(r, { x: 0.5, y: 0.5 }) < 0.03);
      if (free) resources.push({ type: 'sacred', x: 0.5, y: 0.5 });
      else {
        const c = spot(0.2, { mid: true }); // centro occupato (collina, lago…): una coppia speculare
        if (c) addPair({ type: 'sacred', ...c });
      }
    }
    for (let i = 0; i < Math.floor(sacred / 2); i++) {
      // sulla linea di mezzo; se lì c'è acqua (es. un mare centrale) si cerca un punto asciutto neutrale
      const q = midLine(0.24 - i * 0.08, 0.02);
      const p = !wet(q) ? q : spot(0.18);
      if (p) addPair({ type: 'sacred', ...p });
    }
    // punti commerciali ai vertici alto e basso del rombo (sulla linea di mezzo)
    // (sulle mappe d'acqua si cerca la prima terra ferma andando dal vertice verso il centro)
    // (se lì scorre un fiume si prova anche ai lati della linea di mezzo)
    for (let i = 0; i < (m.trade ?? 1); i++) {
      let p = null;
      for (let u = 0.04 + i * 0.08; u <= 0.5 && !p; u += 0.02) {
        for (const d of [0, 0.05, -0.05, 0.09, -0.09]) {
          const q = midLine(u, d);
          if (!wet(q)) {
            p = q;
            break;
          }
        }
      }
      if (p) addPair({ type: 'trade', ...p });
    }
    // boschi di confine: le mappe di AoE4 sono bordate da foreste. Si generano lungo due lati del quadrato
    // (alto e sinistra) e si specchiano sugli altri due, lontano da basi, punti commerciali e acqua.
    if (!islands) {
      const trades = resources.filter((r) => r.type === 'trade');
      const edge = (u) => [pt(u, 0.035), pt(0.035, u)];
      for (let u = 0.1; u <= 0.9; u += 0.085) {
        for (const p of edge(u + between(-0.02, 0.02, rndT))) {
          if (!farFromBases(p, 0.17) || trades.some((t) => dist(t, p) < 0.1) || wet(p)) continue;
          addPair({ type: 'wood', count: Math.max(10, Math.round(between(45, 85, rndT) * m.wood)), ...p });
        }
      }
    }

    // boschi, caccia e miniere neutrali
    const forests = Math.max(1, Math.round((islands ? 2 : 3) * m.wood));
    for (let i = 0; i < forests; i++) {
      const p = spot(0.2);
      if (p) addPair({ type: 'wood', count: Math.round(between(25, 60) * m.wood) || 10, ...p });
    }
    for (let i = 0; i < Math.round(2 * m.hunt); i++) {
      const p = spot(0.2);
      if (p) addPair({ type: 'food', kind: 'deer', count: Math.max(1, Math.round(4 * m.hunt)), ...p });
    }
    if (m.hunt >= 0.6) {
      const p = spot(0.22, { mid: true });
      if (p) addPair({ type: 'food', kind: 'boar', count: 1, ...p });
    }
    for (let i = 0; i < Math.max(1, Math.round(2 * m.gold)); i++) {
      const p = spot(0.22, { mid: true });
      if (p) addPair({ type: 'gold', size: 'small', ...p });
    }
    for (let i = 0; i < Math.max(1, Math.round(m.stone)); i++) {
      const p = spot(0.22);
      if (p) addPair({ type: 'stone', size: 'small', ...p });
    }
    if (profile.features.some((f) => f.kind === 'marsh')) {
      for (let i = 0; i < 2; i++) {
        const p = spot(0.18);
        if (p) addPair({ type: 'food', kind: 'berries', count: Math.round(6 * m.berries), ...p });
      }
    }

    const order = ['gold', 'stone', 'wood', 'food', 'relic', 'sacred', 'trade'];
    resources.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
    return {
      schema: 2,
      map: slug(mapName),
      format,
      name: String(mapName),
      type: profile.type,
      biome: profile.biome,
      description: profile.desc,
      estimated: true,
      players,
      resources,
      terrain,
    };
  }

  // Arco di cerchio come polilinea (gradi)
  function arc(cx, cy, r, from, to) {
    const pts = [];
    for (let a = from; a <= to; a += (to - from) / 8) {
      const rad = (a * Math.PI) / 180;
      pts.push([r3(cx + Math.cos(rad) * r), r3(cy + Math.sin(rad) * r)]);
    }
    return pts;
  }

  return { generate, teamPositions, mirror };
});
