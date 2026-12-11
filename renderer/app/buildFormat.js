// Formati delle build: validazione e conversione da formati esterni.
// Condiviso tra la finestra (caricato con <script>, espone window.BuildFormat)
// e il processo principale (require), così importazione da file e "Incolla" capiscono gli stessi formati.
//
// Formati riconosciuti:
//  - HelperAGE:            { name, civ, steps: [{ trigger, value, at, text, food, wood, gold, stone, build }] }
//                          at = tempo previsto dello step ("m:ss", facoltativo): l'orario della build originale,
//                          anche quando lo step scatta a villager; serve per anticipo/ritardo e per il ripasso.
//  - aoe4guides.com / RTS Overlay: { name, civilization, author, build_order: [{ time, villager_count, resources, notes }] }
//  - aoe4guide.it:         { title, description, author_nickname, steps: [{ time, action, note }] }
//                          (anche la riga di una civiltà: { name, build_orders: [...] })
// In entrambi i casi è accettato anche un array di build.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BuildFormat = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const TRIGGER_KEYS = ['villagers', 'time', 'food', 'wood', 'gold', 'stone', 'manual'];
  const RES_KEYS = ['food', 'wood', 'gold', 'stone', 'build'];

  const clip = (v, n) => String(v ?? '').slice(0, n);
  const num = (v, max = 999) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
  // Tempo "m:ss" (anche "mm:ss" o "h:mm:ss" → minuti totali); altrimenti stringa vuota
  function clock(v) {
    const m = String(v ?? '').trim().match(/^(\d{1,3}):([0-5]\d)(?::([0-5]\d))?$/);
    if (!m) return '';
    if (m[3] !== undefined) return `${Number(m[1]) * 60 + Number(m[2])}:${m[3]}`;
    return `${Number(m[1])}:${m[2]}`;
  }

  // Normalizza una build arrivata dall'esterno: solo campi noti, lunghezze limitate.
  function sanitizeBuild(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.steps)) throw new Error('Non contiene una build valida.');
    const steps = raw.steps.slice(0, 200).map((s) => {
      const trigger = TRIGGER_KEYS.includes(s?.trigger) ? s.trigger : 'manual';
      const out = { trigger, value: trigger === 'manual' ? '' : clip(s.value, 10), at: clock(s?.at), text: clip(s.text, 600) };
      for (const k of RES_KEYS) out[k] = num(s[k]);
      return out;
    });
    if (!steps.length) throw new Error('La build non ha step.');
    return {
      name: clip(raw.name, 80) || 'Build importata',
      civ: clip(raw.civ, 40),
      author: clip(raw.author, 40),
      villagerGoal: num(raw.villagerGoal, 500) || 100,
      notes: clip(raw.notes, 2000),
      steps,
    };
  }

  // ---------------- aoe4guides.com / RTS Overlay ----------------

  // Le note contengono icone come "@unit_worker/villager.webp@": diventano emoji o parole leggibili.
  const ICONS = {
    'villager': '👷', 'villager-japanese': '👷', 'villager-china': '👷', 'villager-byzantine': '👷',
    'resource_food': '🍖', 'resource_wood': '🌲', 'resource_gold': '💰', 'resource_stone': '🧱',
    'gaiatreeprototypetree': '🌲', 'wood': '🌲', 'food': '🍖', 'gold': '💰', 'stone': '🧱',
    'sheep': '🐑', 'boar': '🐗', 'deer': '🦌', 'berrybush': '🍇', 'fish': '🐟', 'rally': '🚩',
    'repair': '🔨', 'build': '🔨', 'time': '⏱', 'population': '👥', 'house': '🏠',
    'town-center': 'TC', 'town_center': 'TC',
    'age_1': 'Età I', 'age_2': 'Età II (Feudale)', 'age_3': 'Età III (Castelli)', 'age_4': 'Età IV (Imperiale)',
  };

  function iconLabel(path) {
    const file = path.split('/').pop().replace(/\.(webp|png|jpe?g|svg)$/i, '');
    if (ICONS[file]) return ICONS[file];
    // "koka-township-1" -> "Koka Township", "oda_daimyo_1" -> "Oda Daimyo"
    return file
      .replace(/[-_]\d+$/, '')
      .replace(/^(ability|abilities|tech|technology|unit|building)[-_]/i, '')
      .split(/[-_]+/)
      .filter(Boolean)
      .map((w) => w[0].toUpperCase() + w.slice(1))
      .join(' ');
  }

  const ENTITIES = { '&gt;': '>', '&lt;': '<', '&amp;': '&', '&quot;': '"', '&#39;': "'", '&apos;': "'", '&nbsp;': ' ' };

  function cleanNote(note) {
    return String(note ?? '')
      .replace(/&(gt|lt|amp|quot|#39|apos|nbsp);/g, (m) => ENTITIES[m])
      .replace(/<[^>]*>/g, '') // eventuale HTML
      .replace(/@([^@\s]+\.(?:webp|png|jpe?g|svg))@/gi, (_m, p) => ` ${iconLabel(p)} `)
      .replace(/\s+([,.;:)])/g, '$1')
      .replace(/\(\s+/g, '(')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  const TIME_RE = /^\d{1,2}:\d{2}$/;

  function isAoe4Guides(o) {
    return !!o && typeof o === 'object' && Array.isArray(o.build_order);
  }

  function fromAoe4Guides(o) {
    const steps = [];
    let lastVill = 0;
    for (const e of o.build_order) {
      const notes = (Array.isArray(e?.notes) ? e.notes : [e?.notes]).map(cleanNote).filter(Boolean);
      const vill = Number(e?.villager_count);
      const time = TIME_RE.test(String(e?.time ?? '').trim()) ? String(e.time).trim() : '';
      if (!notes.length) continue; // passi vuoti (spesso l'ultimo)

      // Condizione: villager se il numero sale, altrimenti tempo (due step con gli stessi villager
      // scatterebbero insieme), altrimenti manuale.
      let trigger = 'manual';
      let value = '';
      if (vill > 0 && vill > lastVill) {
        trigger = 'villagers';
        value = String(vill);
      } else if (time) {
        trigger = 'time';
        value = time;
      }
      if (vill > 0) lastVill = Math.max(lastVill, vill);

      const r = e?.resources || {};
      steps.push({
        trigger,
        value,
        at: time, // l'orario della guida resta anche quando lo step scatta a villager
        text: notes.join(' · '),
        food: r.food,
        wood: r.wood,
        gold: r.gold,
        stone: r.stone,
        build: r.builder ?? r.build,
      });
    }

    const notes = [
      o.description,
      [o.strategy, o.map, o.season].filter(Boolean).join(' · '),
      o.source ? 'Fonte: ' + o.source : '',
      o.video ? 'Video: ' + String(o.video).replace('/embed/', '/watch?v=') : '',
    ]
      .filter(Boolean)
      .join('\n');
    const maxVill = Math.max(0, ...o.build_order.map((e) => Number(e?.villager_count) || 0));

    return {
      name: o.name,
      civ: o.civilization || o.civ,
      author: o.author,
      villagerGoal: Math.max(100, maxVill),
      notes,
      steps,
    };
  }

  // ---------------- aoe4guide.it ----------------
  // { id, title, difficulty, description, map, author_nickname, source, steps: [{ time: "mm:ss", action, note }] }
  // Nessun conteggio dei villager: gli step avanzano con l'orologio di gioco.

  function isAoe4GuideIt(o) {
    return !!o && typeof o === 'object' && typeof o.title === 'string' && Array.isArray(o.steps) &&
      o.steps.some((s) => s && typeof s === 'object' && ('action' in s || 'note' in s));
  }

  function fromAoe4GuideIt(o, civName) {
    const steps = [];
    let lastTime = '';
    for (const s of o.steps) {
      const action = cleanNote(s?.action);
      const note = cleanNote(s?.note);
      const text = [action, note].filter(Boolean).join(' — ');
      if (!text) continue;
      const time = clock(s?.time);
      // il primo step parte subito; poi tempo se c'è (e non è uguale al precedente), altrimenti manuale
      let trigger = 'manual';
      let value = '';
      if (!steps.length) {
        trigger = 'time';
        value = time || '0:00';
      } else if (time && time !== lastTime) {
        trigger = 'time';
        value = time;
      }
      if (time) lastTime = time;
      steps.push({ trigger, value, at: time, text });
    }
    const diff = ['', 'Facile', 'Media', 'Difficile'][Number(o.difficulty)] || '';
    const notes = [
      o.description,
      [diff && 'Difficoltà: ' + diff, o.map].filter(Boolean).join(' · '),
      o.source ? 'Fonte: ' + o.source : '',
      o.id ? 'Da aoe4guide.it' : '',
    ]
      .map((x) => cleanNote(x))
      .filter(Boolean)
      .join('\n');
    return {
      name: o.title,
      civ: civName || o.civ || o.civilization || '',
      author: o.author_nickname || o.author,
      villagerGoal: 100,
      notes,
      steps,
    };
  }

  // Accetta un oggetto (o una stringa JSON) in uno dei formati noti e restituisce un array di build valide.
  function parseBuilds(input) {
    let data = input;
    if (typeof input === 'string') {
      try {
        data = JSON.parse(input);
      } catch {
        throw new Error('JSON non valido: controlla di averlo copiato tutto.');
      }
    }
    const list = Array.isArray(data) ? data : [data];
    const out = [];
    for (const item of list) {
      if (isAoe4Guides(item)) out.push(sanitizeBuild(fromAoe4Guides(item)));
      else if (isAoe4GuideIt(item)) out.push(sanitizeBuild(fromAoe4GuideIt(item)));
      else if (item && Array.isArray(item.build_orders)) {
        // riga di una civiltà di aoe4guide.it con tutte le sue build
        for (const bo of item.build_orders) if (isAoe4GuideIt(bo)) out.push(sanitizeBuild(fromAoe4GuideIt(bo, item.name)));
      } else if (item && Array.isArray(item.steps)) out.push(sanitizeBuild(item));
    }
    if (!out.length) throw new Error('Formato non riconosciuto: servono una build HelperAGE, aoe4guides.com o aoe4guide.it.');
    return out;
  }

  return { TRIGGER_KEYS, RES_KEYS, clip, num, clock, sanitizeBuild, fromAoe4Guides, fromAoe4GuideIt, cleanNote, parseBuilds };
});
