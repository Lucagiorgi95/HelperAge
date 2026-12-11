// Counter Matrix — motore di combattimento con le regole di AoE4, sui dati delle unità di AoE4 World.
// Nessuna dipendenza dal DOM: globale `Combat` (e module.exports per i test).
//
// Regole applicate (quelle del gioco, senza tecnologie del fabbro, abilità, micro o formazioni):
//   danno per colpo = max(1, danno base + bonus contro le classi del bersaglio − armatura del bersaglio)
//                     (armatura da mischia contro armi da mischia, armatura a distanza contro armi a distanza)
//   un bonus vale se il bersaglio ha TUTTE le classi di almeno uno dei gruppi del bonus
//   DPS = danno per colpo × colpi per attacco ÷ intervallo d'attacco
//   tempo per uccidere = colpi necessari × intervallo
// Classi del bersaglio: i bonus usano etichette generiche ("light", "war", "heavy"…) mentre le unità hanno
//   anche classi composte ("infantry_light", "war_elephant"): un'unità ha un'etichetta se è una sua classe,
//   una parte di una classe composta o una parola della sua categoria (es. "Light Melee Infantry").
// Scontro a parità di risorse: due eserciti da ARMY (1200) risorse.
//   1) Avvicinamento: chi ha più gittata colpisce mentre il nemico copre la differenza di gittata
//      alla sua velocità di movimento (max 8 s): le unità uccise così escono dallo scontro.
//   2) Mischia/scambio (legge quadratica di Lanchester): A vince se NA² · kA > NB² · kB,
//      con N = unità rimaste e k = DPS contro il nemico ÷ punti vita del nemico.
//   Rapporto di forza ρ = (NA² · kA) / (NB² · kB): ρ > 1 favorisce A.
//   Non considera kiting, micro, formazioni, abilità e tecnologie.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Combat = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const AGES = [
    [2, 'Feudale'],
    [3, 'Castelli'],
    [4, 'Imperiale'],
  ];
  const AGE_NAME = { 1: 'Età buia', 2: 'Feudale', 3: 'Castelli', 4: 'Imperiale' };

  // Famiglie per i filtri (dalla classe del gioco)
  const FAMILIES = [
    ['inf', 'Fanteria'],
    ['cav', 'Cavalleria'],
    ['ranged', 'Distanza'],
    ['gun', 'Polvere da sparo'],
    ['unique', 'Uniche'],
  ];

  const ARMY = 1200; // risorse per esercito nello scontro simulato (circa 10 unità)
  const MAX_APPROACH = 8; // secondi massimi di tiro libero durante l'avvicinamento

  const has = (classes, c) => classes.includes(c);

  // Etichette del bersaglio: le sue classi, più le etichette che NON esistono come classe a sé
  // (es. "light", "war") ricavate dalle parti delle classi composte ("infantry_light", "war_elephant")
  // e dalle parole della categoria ("Light Melee Infantry").
  // `standalone` = tutte le classi usate da sole nei dati: le loro parti non si aggiungono mai, altrimenti
  // "find_non_siege_land_military" (= unità militare NON d'assedio) darebbe a tutti l'etichetta "siege".
  function tags(classes, display, standalone = new Set()) {
    const t = new Set(classes);
    const add = (p) => {
      if (p && !/^\d+$/.test(p) && !standalone.has(p)) t.add(p);
    };
    for (const c of classes) if (c.includes('_')) c.split('_').forEach(add);
    String(display || '').toLowerCase().split(/\s+/).forEach(add);
    return [...t];
  }

  // Classi che compaiono da sole in almeno un'unità
  function standaloneClasses(units) {
    const s = new Set();
    for (const u of units || []) {
      for (const c of u.classes || []) s.add(c);
      for (const v of u.variations || []) for (const c of v.classes || []) s.add(c);
    }
    return s;
  }
  const isNaval = (u) => u.classes.some((c) => /naval|ship/.test(c));

  // Arma principale da combattimento: la prima di mischia o a distanza (torcia e assedio esclusi)
  const mainWeapon = (v) => (v.weapons || []).find((w) => (w.type === 'melee' || w.type === 'ranged') && w.damage > 0) || null;

  // Unità terrestri da combattimento: niente navi, assedio, lavoratori o unità senza arma da mischia/distanza
  function isCombatUnit(u) {
    if (isNaval(u) || has(u.classes, 'siege') || has(u.classes, 'worker')) return false;
    if (!(has(u.classes, 'military') || has(u.classes, 'land_military'))) return false;
    return u.variations.some((v) => mainWeapon(v));
  }

  function family(v, u) {
    const c = v.classes.length ? v.classes : u.classes;
    const f = [];
    if (has(c, 'gunpowder') || c.some((x) => /gunpowder/.test(x))) f.push('gun');
    if (has(c, 'cavalry') || has(c, 'military_cavalry')) f.push('cav');
    else if (has(c, 'infantry')) f.push('inf');
    if (mainWeapon(v)?.type === 'ranged') f.push('ranged');
    if (u.unique || v.unique) f.push('unique');
    return f;
  }

  // Variante disponibile all'età `age` (la più avanzata non oltre quell'età), per una civiltà o per tutte.
  function variantAt(u, age, civ = null) {
    const ok = u.variations.filter((v) => v.age <= age && mainWeapon(v) && v.hp > 0 && v.cost > 0 && (!civ || v.civs.includes(civ)));
    if (!ok.length) return null;
    // a parità di età si preferisce la variante della civiltà scelta, poi quella con più civiltà (la "standard")
    return ok.sort((a, b) => b.age - a.age || b.civs.length - a.civs.length)[0];
  }

  // Elenco delle unità da combattimento disponibili all'età (e civiltà) indicata, con le statistiche pronte
  function pool(units, { age = 3, civ = null } = {}) {
    const out = [];
    const standalone = standaloneClasses(units);
    for (const u of units || []) {
      if (!isCombatUnit(u)) continue;
      const v = variantAt(u, age, civ);
      if (!v) continue;
      const w = mainWeapon(v);
      out.push({
        id: u.id,
        name: u.name,
        icon: v.icon || u.icon || '',
        unique: !!(u.unique || v.unique),
        age: v.age,
        civs: v.civs,
        classes: tags(v.classes.length ? v.classes : u.classes, u.display?.[0], standalone),
        display: u.display?.[0] || '',
        hp: v.hp,
        cost: v.cost,
        costs: v.costs || {},
        armor: { melee: v.armor?.melee || 0, ranged: v.armor?.ranged || 0 },
        speed: v.speed,
        weapon: w,
        families: family(v, u),
      });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  // Bonus totale dell'arma contro le classi del bersaglio
  function bonusVs(w, target) {
    let b = 0;
    const hits = [];
    for (const m of w.bonus || []) {
      const g = m.groups.find((grp) => grp.every((c) => target.classes.includes(c)));
      if (g) {
        b += m.value;
        hits.push({ value: m.value, classes: g });
      }
    }
    return { total: b, hits };
  }

  // Attacco di a contro b: danno per colpo, DPS, colpi e tempo per uccidere
  function attack(a, b) {
    const w = a.weapon;
    const bonus = bonusVs(w, b);
    const armor = w.type === 'melee' ? b.armor.melee : b.armor.ranged;
    const hit = Math.max(1, w.damage + bonus.total - armor);
    const perAttack = hit * (w.burst || 1);
    const attacks = Math.ceil(b.hp / perAttack);
    return {
      base: w.damage,
      bonus,
      armor,
      hit,
      burst: w.burst || 1,
      dps: perAttack / w.interval,
      attacks,
      ttk: attacks * w.interval,
    };
  }

  // Secondi di tiro libero di a mentre b si avvicina (a deve avere più gittata di b)
  function approach(a, b) {
    const gap = (a.weapon.range || 0) - (b.weapon.range || 0);
    if (gap <= 0.5) return 0;
    return Math.min(MAX_APPROACH, gap / Math.max(0.5, b.speed || 1));
  }

  // Scontro a parità di risorse tra a e b
  function duel(a, b) {
    const ab = attack(a, b);
    const ba = attack(b, a);
    let nA = ARMY / a.cost;
    let nB = ARMY / b.cost;
    // 1) avvicinamento: tiro libero di chi ha più gittata
    const tA = approach(a, b);
    const tB = approach(b, a);
    const lostB = Math.min(nB, (nA * ab.dps * tA) / b.hp);
    const lostA = Math.min(nA, (nB * ba.dps * tB) / a.hp);
    nA -= lostA;
    nB -= lostB;
    // 2) scambio (Lanchester): rapporto di forza delle unità rimaste
    const kA = ab.dps / b.hp;
    const kB = ba.dps / a.hp;
    const ratio = nB <= 0.01 ? 16 : nA <= 0.01 ? 1 / 16 : Math.min(16, Math.max(1 / 16, (nA * nA * kA) / (nB * nB * kB)));
    return { ab, ba, ratio, approach: { a: tA, b: tB, lostA, lostB }, score: Math.log2(ratio), verdict: verdict(ratio) };
  }

  const VERDICTS = [
    [2.5, 'strong', 'Lo contrasta nettamente'],
    [1.4, 'good', 'In vantaggio'],
    [0.71, 'even', 'Equilibrato'],
    [0.4, 'bad', 'In svantaggio'],
    [0, 'awful', 'Ne viene contrastato'],
  ];
  function verdict(ratio) {
    const v = VERDICTS.find(([min]) => ratio >= min);
    return { key: v[1], label: v[2] };
  }

  // Migliori risposte a una composizione nemica: [{ unit, count }]
  // Il punteggio è la media dei log-rapporti pesata sulle risorse che il nemico ha in ogni unità.
  function counters(enemy, candidates) {
    const total = enemy.reduce((s, e) => s + e.unit.cost * e.count, 0) || 1;
    return candidates
      .map((c) => {
        const vs = enemy.map((e) => ({ enemy: e.unit, weight: (e.unit.cost * e.count) / total, d: duel(c, e.unit) }));
        const score = vs.reduce((s, x) => s + x.weight * x.d.score, 0);
        return { unit: c, score, ratio: 2 ** score, verdict: verdict(2 ** score), vs };
      })
      .sort((a, b) => b.score - a.score);
  }

  // Come rende un'unità contro tutte le unità dell'altra parte, a parità di risorse (stessa scala della matrice):
  // media dei log-rapporti, scontri dal migliore al peggiore, quelli che vince (best) e quelli che perde (worst)
  function profile(unit, opponents, k = 3) {
    if (!opponents.length) return null;
    const vs = opponents.map((o) => ({ unit: o, d: duel(unit, o) })).sort((a, b) => b.d.score - a.d.score);
    const score = vs.reduce((s, x) => s + x.d.score, 0) / vs.length;
    const wins = (x) => x.d.verdict.key === 'strong' || x.d.verdict.key === 'good';
    const losses = (x) => x.d.verdict.key === 'bad' || x.d.verdict.key === 'awful';
    return {
      score,
      ratio: 2 ** score,
      verdict: verdict(2 ** score),
      vs,
      best: vs.filter(wins).slice(0, k),
      worst: vs.filter(losses).reverse().slice(0, k),
    };
  }

  // Descrizione di AoE4 World (in inglese): "+ pregio", "- difetto", "- Countered by Horsemen and Springald"
  function describe(text) {
    const lines = String(text || '').split('\n').map((l) => l.trim());
    const plus = lines.filter((l) => l.startsWith('+')).map((l) => l.slice(1).trim());
    const minus = [];
    const counteredBy = [];
    for (const l of lines.filter((x) => x.startsWith('-')).map((x) => x.slice(1).trim())) {
      const m = l.match(/^countered by\s+(.+)$/i);
      if (m) counteredBy.push(...m[1].split(/,|\band\b|\bor\b/i).map((s) => s.trim()).filter(Boolean));
      else minus.push(l);
    }
    const summary = lines.find((l) => l && !/^[+-]/.test(l)) || '';
    return { summary, plus, minus, counteredBy };
  }

  return { AGES, AGE_NAME, FAMILIES, VERDICTS, ARMY, tags, standaloneClasses, approach, isCombatUnit, mainWeapon, variantAt, pool, bonusVs, attack, duel, verdict, counters, profile, describe };
});
