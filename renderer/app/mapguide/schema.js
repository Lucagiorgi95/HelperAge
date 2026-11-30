// Mappa interattiva — validazione dei dataset (una mappa + un formato).
// Equivalente minimo di uno schema zod, senza dipendenze: restituisce { ok, errors, value }.
// I dataset generati da layout.js passano sempre da qui (anche nei test).
// UMD: globale `MGSchema` nel renderer, module.exports in Node.
//
// {
//   "schema": 2,
//   "map": "dry-arabia", "format": "1v1",
//   "name": "Dry Arabia", "type": "open", "biome": "arid", "description": "…",
//   "estimated": true,                         // disposizione tipica stimata, non una partita reale
//   "players": [ { "team": 1, "color": "blue", "x": 0.25, "y": 0.75 } ],
//   "resources": [ { "type": "gold", "size": "normal", "x": 0.3, "y": 0.88 },
//                  { "type": "wood", "count": 60, "x": 0.05, "y": 0.95 },
//                  { "type": "food", "kind": "sheep", "count": 4, "x": 0.18, "y": 0.8 },
//                  { "type": "relic", "x": 0.5, "y": 0.5 } ],
//   "terrain": [ { "kind": "water", "x": 0.5, "y": 0.5, "rx": 0.2, "ry": 0.1, "angle": 45 },
//                { "kind": "river", "points": [[0,0],[1,1]], "width": 0.07 },
//                { "kind": "cliff", "points": [[0.2,0.3],[0.3,0.4]] } ]
// }
// Coordinate normalizzate 0..1 nel quadrato NON ruotato (0,0 = angolo in alto a sinistra).

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./resources'));
  else root.MGSchema = factory(root.MGResources);
})(typeof self !== 'undefined' ? self : this, function (R) {
  const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const isCoord = (v) => isNum(v) && v >= 0 && v <= 1;
  const isSize = (v) => isNum(v) && v > 0 && v <= 1.5;
  const isCount = (v) => Number.isInteger(v) && v >= 1 && v <= 10000;
  const isText = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

  function unknownKeys(obj, allowed, path, errors) {
    for (const k of Object.keys(obj)) if (!allowed.includes(k)) errors.push(`${path}.${k}: campo sconosciuto`);
  }

  function points(v, path, errors) {
    if (!Array.isArray(v) || v.length < 2) return errors.push(`${path}: servono almeno 2 punti [x, y]`);
    v.forEach((p, i) => {
      if (!Array.isArray(p) || p.length !== 2 || !isCoord(p[0]) || !isCoord(p[1])) errors.push(`${path}[${i}]: punto [x, y] con valori tra 0 e 1`);
    });
  }

  function validate(data) {
    const errors = [];
    if (!isObj(data)) return { ok: false, errors: ['il dataset non è un oggetto'], value: null };
    unknownKeys(data, ['schema', 'map', 'format', 'name', 'type', 'biome', 'description', 'estimated', 'players', 'resources', 'terrain'], '', errors);

    if (data.schema !== 2) errors.push('schema: deve essere 2');
    if (typeof data.map !== 'string' || !SLUG.test(data.map)) errors.push('map: slug minuscolo con trattini, es. "dry-arabia"');
    if (!(data.format in R.FORMATS)) errors.push(`format: uno tra ${Object.keys(R.FORMATS).join(', ')}`);
    if (!isText(data.name, 60)) errors.push('name: testo (max 60 caratteri)');
    if (!isText(data.description, 600)) errors.push('description: testo (max 600 caratteri)');
    if (!R.MAP_TYPES.includes(data.type)) errors.push(`type: uno tra ${R.MAP_TYPES.join(', ')}`);
    if (typeof data.estimated !== 'boolean') errors.push('estimated: true o false');
    if (!R.BIOMES.includes(data.biome)) errors.push(`biome: uno tra ${R.BIOMES.join(', ')}`);

    // Giocatori: tanti quanti ne prevede il formato, divisi in due squadre uguali
    if (!Array.isArray(data.players)) errors.push('players: serve un elenco');
    else {
      const expected = R.FORMATS[data.format];
      if (expected && data.players.length !== expected) errors.push(`players: ${data.format} richiede ${expected} giocatori, trovati ${data.players.length}`);
      const colors = new Set();
      data.players.forEach((p, i) => {
        const at = `players[${i}]`;
        if (!isObj(p)) return errors.push(`${at}: serve un oggetto`);
        unknownKeys(p, ['team', 'color', 'x', 'y'], at, errors);
        if (p.team !== 1 && p.team !== 2) errors.push(`${at}.team: 1 o 2`);
        if (!(p.color in R.PLAYER_COLORS)) errors.push(`${at}.color: uno tra ${Object.keys(R.PLAYER_COLORS).join(', ')}`);
        else if (colors.has(p.color)) errors.push(`${at}.color: "${p.color}" usato due volte`);
        colors.add(p.color);
        if (!isCoord(p.x) || !isCoord(p.y)) errors.push(`${at}: x e y tra 0 e 1`);
      });
      const t1 = data.players.filter((p) => p?.team === 1).length;
      if (expected && t1 !== expected / 2) errors.push(`players: le squadre devono avere ${expected / 2} giocatori ciascuna`);
    }

    // Risorse
    if (!Array.isArray(data.resources)) errors.push('resources: serve un elenco');
    else
      data.resources.forEach((r, i) => {
        const at = `resources[${i}]`;
        if (!isObj(r)) return errors.push(`${at}: serve un oggetto`);
        if (!R.TYPES.includes(r.type)) return errors.push(`${at}.type: uno tra ${R.TYPES.join(', ')}`);
        if (!isCoord(r.x) || !isCoord(r.y)) errors.push(`${at}: x e y tra 0 e 1`);
        if (r.type === 'gold' || r.type === 'stone') {
          unknownKeys(r, ['type', 'size', 'x', 'y'], at, errors);
          if (!R.MINE_SIZES.includes(r.size)) errors.push(`${at}.size: uno tra ${R.MINE_SIZES.join(', ')}`);
        } else if (r.type === 'wood') {
          unknownKeys(r, ['type', 'count', 'x', 'y'], at, errors);
          if (!isCount(r.count)) errors.push(`${at}.count: numero intero di alberi (1-10000)`);
        } else if (r.type === 'food') {
          unknownKeys(r, ['type', 'kind', 'count', 'x', 'y'], at, errors);
          if (!R.FOOD_KINDS.includes(r.kind)) errors.push(`${at}.kind: uno tra ${R.FOOD_KINDS.join(', ')}`);
          if (!isCount(r.count)) errors.push(`${at}.count: numero intero di animali, cespugli o banchi (1-10000)`);
        } else {
          unknownKeys(r, ['type', 'x', 'y'], at, errors);
        }
      });

    // Terreno
    if (!Array.isArray(data.terrain)) errors.push('terrain: serve un elenco (anche vuoto)');
    else
      data.terrain.forEach((t, i) => {
        const at = `terrain[${i}]`;
        if (!isObj(t)) return errors.push(`${at}: serve un oggetto`);
        if (!R.TERRAIN_KINDS.includes(t.kind)) return errors.push(`${at}.kind: uno tra ${R.TERRAIN_KINDS.join(', ')}`);
        if (t.kind === 'river' || t.kind === 'cliff') {
          unknownKeys(t, ['kind', 'points', 'width'], at, errors);
          points(t.points, `${at}.points`, errors);
          if (t.kind === 'river' && !isSize(t.width)) errors.push(`${at}.width: larghezza tra 0 e 1`);
        } else {
          unknownKeys(t, ['kind', 'x', 'y', 'rx', 'ry', 'angle'], at, errors);
          if (!isNum(t.x) || !isNum(t.y) || t.x < -0.5 || t.x > 1.5 || t.y < -0.5 || t.y > 1.5) errors.push(`${at}: centro x, y non valido`);
          if (!isSize(t.rx) || !isSize(t.ry)) errors.push(`${at}: raggi rx, ry tra 0 e 1,5`);
          if (t.angle !== undefined && !isNum(t.angle)) errors.push(`${at}.angle: gradi`);
        }
      });

    return { ok: errors.length === 0, errors, value: errors.length ? null : data };
  }

  return { validate };
});
