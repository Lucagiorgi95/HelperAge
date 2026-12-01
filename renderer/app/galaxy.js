// Matchup Galaxy: astrolabio con la tua civiltà al centro e i rivali in orbita per durezza del duello.
// Usa le globali di app.js (S, $, esc, civColor, debounce, saveSettings, api) e di matchups.js (Matchups).

// stats: ultima risposta di AoE4 World per la lega scelta; loading: richiesta in corso
const G = { sel: null, built: false, stats: null, loading: false };

const RANK_LEVELS = [
  ['', 'Tutte le leghe'],
  ['≤silver', 'Fino ad Argento'],
  ['gold', 'Oro'],
  ['platinum', 'Platino'],
  ['≥diamond', 'Diamante e oltre'],
  ['≥conqueror', 'Conquistatore'],
];

// Orbite dalla più interna (duelli più duri) alla più esterna (favorevoli)
const ORBIT_R = [108, 164, 220, 276];
const ORBIT_SPEED = [240, 300, 360, 420]; // secondi per un giro completo
const TIER_ORDER = [3, 2, 1, 0]; // indice orbita → indice fascia in Matchups.TIERS

function mxSettings() {
  S.settings.matchup ||= { civ: '', personal: {} };
  S.settings.matchup.personal ||= {};
  S.settings.matchup.rankLevel ??= '';
  S.settings.matchup.useData ??= true;
  return S.settings.matchup;
}

// Dati reali da usare ora (null = stima del modello)
const liveStats = () => (mxSettings().useData && G.stats?.pairs ? G.stats : null);

async function loadStats(force = false) {
  const m = mxSettings();
  if (!m.useData) return;
  const rankLevel = m.rankLevel;
  // dati della stessa lega già in memoria e validi: niente richiesta né secondo ridisegno all'apertura della scheda
  if (!force && G.stats?.rankLevel === rankLevel && isFresh(G.stats)) return;
  G.loading = true;
  renderSource();
  let res;
  try {
    res = await api.invoke('matchups:stats', { rankLevel, force });
  } catch (e) {
    res = { rankLevel, error: cleanErr(e) };
  }
  if (!mxSettings().useData) {
    // dati reali disattivati mentre si scaricavano: niente più "caricamento" in sospeso
    G.loading = false;
    renderSource();
    return;
  }
  if (mxSettings().rankLevel !== rankLevel) return; // risposta superata da un cambio di lega
  G.stats = res;
  G.loading = false;
  renderGalaxy();
}

function ago(ts) {
  const min = Math.round((Date.now() - ts) / 60000);
  if (min < 1) return 'adesso';
  if (min < 60) return `${min} min fa`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h fa` : `${Math.round(h / 24)} g fa`;
}

const pct = (x) => x.toFixed(1).replace('.', ',') + '%';
const fmtInt = (n) => n.toLocaleString('it-IT');
const fmtMin = (sec) => `${Math.round(sec / 60)} min`;

// Riga sotto l'astrolabio: da dove vengono le fasce
function renderSource() {
  const m = mxSettings();
  const box = $('mxSource');
  if (!box) return;
  let html;
  if (!m.useData) {
    html = `<span class="mx-src model">Stima di HelperAGE</span> Fasce calcolate dai profili delle civiltà, non da partite reali.`;
  } else if (G.loading && !G.stats?.pairs) {
    html = `<span class="mx-src">Caricamento…</span> Scarico i win rate da AoE4 World.`;
  } else if (G.stats?.pairs) {
    const rl = RANK_LEVELS.find(([v]) => v === (G.stats.rankLevel || ''))?.[1] || 'Tutte le leghe';
    html = `<span class="mx-src data">Dati reali</span> Win rate ranked 1v1 di AoE4 World · ${esc(rl)} · patch attuali ·
      aggiornati ${ago(G.stats.fetchedAt)}${G.loading ? ' · aggiorno…' : ''}
      ${G.stats.error ? `<div class="mx-src-err">Ultimo aggiornamento non riuscito: uso la copia salvata.</div>` : ''}`;
  } else {
    html = `<span class="mx-src err">Dati non disponibili</span> ${esc(G.stats?.error || '')} Uso la stima di HelperAGE.`;
  }
  box.innerHTML = `<div class="grow">${html}</div>
    ${m.useData ? `<button class="btn sm" id="mxRefresh" ${G.loading ? 'disabled' : ''} title="Riscarica i dati (al massimo ogni 10 minuti)">↻ Aggiorna</button>` : ''}`;
  box.querySelector('#mxRefresh')?.addEventListener('click', () => loadStats(true));
}

function myCiv() {
  const m = mxSettings();
  if (Matchups.byId[m.civ]) return Matchups.byId[m.civ];
  const active = S.builds.find((b) => b.id === S.settings.activeBuildId);
  return Matchups.findCiv(active?.civ) || Matchups.findCiv(active?.name) || Matchups.CIVS[0];
}

const pKey = (me, them) => `${me.id}>${them.id}`;
const personal = (me, them) => mxSettings().personal[pKey(me, them)] || {};
function setPersonal(me, them, patch) {
  const all = mxSettings().personal;
  const v = { ...all[pKey(me, them)], ...patch };
  if (v.tier === null || v.tier === undefined) delete v.tier;
  if (!v.note) delete v.note;
  if (Object.keys(v).length) all[pKey(me, them)] = v;
  else delete all[pKey(me, them)];
  saveSettings();
}

// Rivali con la fascia effettiva (la valutazione personale vince su quella stimata)
function rivals(me) {
  return Matchups.galaxy(me.id, liveStats()).map((r) => {
    const p = personal(me, r.civ);
    const tier = Number.isInteger(p.tier) ? p.tier : r.tier;
    return { ...r, tier, custom: Number.isInteger(p.tier), note: p.note || '' };
  });
}

// ---------------------------------------------------------------------
// Astrolabio
// ---------------------------------------------------------------------

function ticksSvg(r, n, long) {
  let s = '';
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const l = i % long === 0 ? 10 : 4;
    const c = Math.cos(a);
    const d = Math.sin(a);
    s += `<line x1="${(c * r).toFixed(1)}" y1="${(d * r).toFixed(1)}" x2="${(c * (r - l)).toFixed(1)}" y2="${(d * (r - l)).toFixed(1)}"/>`;
  }
  return s;
}

function galaxySvg(me, list) {
  const rings = ORBIT_R.map((r, i) => {
    const tier = TIER_ORDER[i];
    const members = list.filter((x) => x.tier === tier);
    const offset = i * 2.399963 - Math.PI / 2; // angolo aureo: le orbite non si allineano
    // Orbita affollata (es. tante correzioni personali sulla stessa fascia): i nodi si rimpiccioliscono
    const scale = Math.min(1, (2 * Math.PI * r) / Math.max(1, members.length) / 58).toFixed(3);
    const nodes = members
      .map((x, k) => {
        const a = offset + (k / members.length) * Math.PI * 2;
        const px = (Math.cos(a) * r).toFixed(1);
        const py = (Math.sin(a) * r).toFixed(1);
        const sel = G.sel === x.civ.id;
        const info = x.real ? `vinci il ${pct(x.real.wr)} su ${fmtInt(x.real.games)} partite` : x.mirror ? 'mirror' : 'stima';
        return `${sel ? `<line class="gx-beam" x1="0" y1="0" x2="${px}" y2="${py}"/>` : ''}
          <g class="gx-node t${tier} ${sel ? 'sel' : ''} ${x.mirror ? 'mirror' : ''} ${x.custom ? 'custom' : ''} ${x.real?.few ? 'few' : ''}"
             transform="translate(${px} ${py}) scale(${scale})" data-id="${x.civ.id}" tabindex="0" role="button"
             aria-label="${esc(x.civ.name)}: ${esc(Matchups.TIERS[tier].label)}, ${esc(info)}">
            <g class="gx-spin" style="animation-duration:${ORBIT_SPEED[i]}s">
              <circle class="gx-box" r="36"/>
              <circle class="gx-halo" r="27"/>
              <g class="gx-flag" clip-path="url(#gxClip)">${CivFlags.get(x.civ.id)}</g>
              <circle class="gx-shine" r="20"/>
              <circle class="gx-disc" r="20"/>
              <rect class="gx-tag" x="-15" y="22" width="30" height="11" rx="5.5"/>
              <text class="gx-abbr" y="30.4">${esc(x.civ.abbr)}</text>
              ${x.note ? '<circle class="gx-pin" cx="15" cy="-15" r="4"/>' : ''}
            </g>
            <title>${esc(x.civ.name)} · ${esc(Matchups.TIERS[tier].label)} · ${esc(info)}${x.real?.few ? ' (pochi dati)' : ''}</title>
          </g>`;
      })
      .join('');
    return `<circle class="gx-ring t${tier}" r="${r}"/>
      <g class="gx-orbit ${i % 2 ? 'rev' : ''}" style="animation-duration:${ORBIT_SPEED[i]}s">${nodes}</g>`;
  }).join('');

  const labels = ORBIT_R.map((r, i) => {
    const t = Matchups.TIERS[TIER_ORDER[i]];
    return `<text class="gx-ring-label t${TIER_ORDER[i]}" x="0" y="${r - 6}">${esc(t.label.toUpperCase())}</text>`;
  }).join('');

  return `<svg class="gx" viewBox="-320 -320 640 640" aria-label="Astrolabio dei matchup">
    <defs>
      <clipPath id="gxClip"><circle r="20"/></clipPath>
      <radialGradient id="gxCore" cx="50%" cy="40%" r="60%">
        <stop offset="0%" stop-color="#fff3cf"/><stop offset="55%" stop-color="#d9b45f"/><stop offset="100%" stop-color="#8a6420"/>
      </radialGradient>
      <linearGradient id="gxShine" x1="0" y1="0" x2="0.6" y2="1"><stop offset="0%" stop-color="rgba(255,255,255,.45)"/><stop offset="55%" stop-color="rgba(255,255,255,0)"/><stop offset="100%" stop-color="rgba(0,0,0,.25)"/></linearGradient>
      <radialGradient id="gxGlow"><stop offset="0%" stop-color="rgba(217,180,95,.35)"/><stop offset="100%" stop-color="rgba(217,180,95,0)"/></radialGradient>
    </defs>
    <circle r="316" class="gx-rim"/>
    <g class="gx-ticks">${ticksSvg(312, 120, 10)}</g>
    <circle r="300" class="gx-rim2"/>
    <path class="gx-cross" d="M-300 0H300M0 -300V300"/>
    ${labels}
    ${rings}
    <circle r="78" fill="url(#gxGlow)"/>
    <g class="gx-core" data-id="${me.id}">
      <circle r="46" fill="url(#gxCore)"/>
      <g transform="scale(2)"><g class="gx-flag" clip-path="url(#gxClip)">${CivFlags.get(me.id)}</g></g>
      <circle r="40" class="gx-core-shine"/>
      <circle r="52" class="gx-core-ring"/>
      <rect class="gx-core-tag" x="-24" y="31" width="48" height="16" rx="8"/>
      <text class="gx-core-abbr" y="43">${esc(me.abbr)}</text>
    </g>
  </svg>`;
}

// ---------------------------------------------------------------------
// Pannello del piano
// ---------------------------------------------------------------------

function phaseBars(me, them) {
  return Matchups.PHASES.map(([k, label]) => {
    const a = me.t[k];
    const b = them.t[k];
    const cls = a > b ? 'win' : a < b ? 'lose' : '';
    return `<div class="mx-phase ${cls}">
      <span class="mx-ph-l">${label}</span>
      <div class="mx-bar me"><i style="width:${a * 20}%"></i></div>
      <div class="mx-bar them"><i style="width:${b * 20}%"></i></div>
    </div>`;
  }).join('');
}

// Riquadro con i numeri reali del matchup (o il motivo per cui mancano)
function statsBox(r) {
  if (r.mirror) return '';
  if (!r.real) {
    const why = mxSettings().useData ? 'Nessun dato reale disponibile per questo matchup' : 'Dati reali disattivati';
    return `<div class="mx-stats none">${why}: fascia ${r.source === 'model' ? 'stimata dai profili delle civiltà' : 'neutra'}.</div>`;
  }
  const s = r.real;
  return `<div class="mx-stats">
    <div class="mx-wr">
      <div class="mx-wr-num t${s.tier}">${pct(s.wr)}</div>
      <div class="mx-wr-lbl">delle partite vinte<br><span class="muted">${fmtInt(s.games)} partite${s.few ? ' · <b class="mx-few">pochi dati</b>' : ''}</span></div>
    </div>
    <div class="mx-wr-bar t${s.tier}"><i style="width:${s.wr.toFixed(1)}%"></i><span class="mid" title="50%"></span></div>
    <div class="mx-stats-foot">
      <span>Durata tipica <b>${fmtMin(s.duration)}</b></span>
      ${Math.abs(s.rawWr - s.wr) >= 0.5 ? `<span title="Con poche partite il win rate viene avvicinato al 50% per non esagerare">Grezzo ${pct(s.rawWr)}</span>` : ''}
      <span>Fonte: AoE4 World</span>
    </div>
  </div>`;
}

function planText(me, them, r, p) {
  const t = Matchups.TIERS[r.tier].label;
  const sec = (title, items) => `${title}\n${items.map((x) => '• ' + x).join('\n')}`;
  return [
    `${me.name} vs ${them.name} — ${t}` +
      (r.real ? ` · win rate ${pct(r.real.wr)} su ${fmtInt(r.real.games)} partite (AoE4 World)` : ''),
    sec('COSA FARE', p.doIt),
    sec('COSA EVITARE', p.avoid),
    sec('IL TUO VANTAGGIO', p.edge),
    p.counters.length ? sec('RISPOSTE', p.counters.map((c) => `${c.unit} → ${c.answer}`)) : '',
    r.note ? 'NOTE\n' + r.note : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function renderPlan(me, list) {
  const box = $('mxPlan');
  const r = list.find((x) => x.civ.id === G.sel);
  if (!r) {
    const hardest = list.filter((x) => !x.mirror).slice(0, 3);
    box.innerHTML = `<div class="mx-empty">
      <div class="mx-empty-ico">✦</div>
      <h3>Scegli un rivale</h3>
      <p class="muted">Clicca su una civiltà in orbita. Più è vicina al centro, più il duello è duro per te.</p>
      <div class="mx-quick">${hardest
        .map((x) => `<button class="btn sm" data-pick="${x.civ.id}">${esc(x.civ.name)}</button>`)
        .join('')}</div>
    </div>`;
    box.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => selectRival(b.dataset.pick)));
    return;
  }

  const them = r.civ;
  const p = Matchups.plan(me, them);
  const tier = Matchups.TIERS[r.tier];
  const li = (arr) => arr.map((x) => `<li>${esc(x)}</li>`).join('');

  box.innerHTML = `
    <div class="mx-head">
      <svg class="mx-flag t${r.tier}" viewBox="-20 -20 40 40" aria-label="${esc(them.name)}">
        <clipPath id="mxFlagClip"><rect x="-20" y="-20" width="40" height="40" rx="7"/></clipPath>
        <g class="gx-flag" clip-path="url(#mxFlagClip)">${CivFlags.get(them.id)}</g>
      </svg>
      <div class="grow">
        <div class="mx-vs">${esc(me.name)} <span>contro</span></div>
        <h2 class="mx-name">${esc(them.name)}</h2>
        <div class="mx-tags">
          <span class="mx-tier t${r.tier}">${esc(tier.label)}${r.custom ? ' · tua valutazione' : ''}</span>
          ${p.mirror ? '<span class="mx-tag">Mirror</span>' : ''}
          ${them.generic ? '' : `<span class="mx-tag">Picco: ${esc(Matchups.peakName(them))}</span>`}
        </div>
      </div>
      <button class="btn sm" id="mxCopy" title="Copia il piano negli appunti">📋 Copia</button>
    </div>

    ${statsBox(r)}

    ${
      me.generic || them.generic || p.mirror
        ? ''
        : `<div class="mx-phases">
      <div class="mx-legend"><span class="me">${esc(me.abbr)} (tu)</span><span class="them">${esc(them.abbr)}</span><span class="mx-legend-note">profili, stima</span></div>
      ${phaseBars(me, them)}
    </div>`
    }

    <div class="mx-sec do"><h3><span>▶</span>Cosa fare</h3><ul>${li(p.doIt)}</ul></div>
    <div class="mx-sec avoid"><h3><span>✕</span>Cosa evitare</h3><ul>${li(p.avoid)}</ul></div>
    <div class="mx-sec edge"><h3><span>★</span>Il tuo vantaggio</h3><ul>${li(p.edge)}</ul></div>

    ${
      p.counters.length
        ? `<div class="mx-sec counters"><h3><span>⚔</span>Le loro unità chiave</h3>
      ${p.counters.map((c) => `<div class="mx-counter"><b>${esc(c.unit)}</b><span>${esc(c.answer)}</span></div>`).join('')}
    </div>`
        : ''
    }

    <div class="mx-personal">
      <h3>La tua esperienza</h3>
      <div class="mx-seg" role="radiogroup" aria-label="Valuta la durezza">
        <button data-tier="" class="${r.custom ? '' : 'on'}">Auto</button>
        ${Matchups.TIERS.map(
          (t, i) => `<button data-tier="${i}" class="t${i} ${r.custom && r.tier === i ? 'on' : ''}">${esc(t.label)}</button>`
        ).join('')}
      </div>
      <textarea id="mxNote" rows="3" placeholder="Appunti personali su questo matchup: cosa ha funzionato, build da usare…">${esc(r.note)}</textarea>
    </div>`;

  box.querySelector('#mxCopy').addEventListener('click', async (e) => {
    await api.invoke('clipboard:write', planText(me, them, r, p));
    e.target.textContent = '✓ Copiato';
    setTimeout(() => e.target.isConnected && (e.target.textContent = '📋 Copia'), 1500);
  });
  box.querySelectorAll('[data-tier]').forEach((b) =>
    b.addEventListener('click', () => {
      setPersonal(me, them, { tier: b.dataset.tier === '' ? null : Number(b.dataset.tier) });
      renderGalaxy();
    })
  );
  box.querySelector('#mxNote').addEventListener(
    'input',
    debounce((e) => {
      setPersonal(me, them, { note: e.target.value.slice(0, 2000) });
      renderGalaxyOnly();
    }, 400)
  );
}

// ---------------------------------------------------------------------
// Render e interazioni
// ---------------------------------------------------------------------

function renderGalaxyOnly() {
  const me = myCiv();
  const list = rivals(me);
  $('mxGalaxy').innerHTML = galaxySvg(me, list);
  $('mxGalaxy')
    .querySelectorAll('.gx-node')
    .forEach((n) => {
      n.addEventListener('click', () => selectRival(n.dataset.id));
      n.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), selectRival(n.dataset.id)));
    });
  const counts = Matchups.TIERS.map((_, i) => list.filter((x) => x.tier === i && !x.mirror).length);
  $('mxSummary').innerHTML = Matchups.TIERS.map(
    (t, i) => `<span class="mx-count t${i}"><b>${counts[i]}</b>${esc(t.label)}</span>`
  ).join('');
  return { me, list };
}

function renderGalaxy() {
  if (!S.settings) return;
  const sel = $('mxCiv');
  const me = myCiv();
  const m = mxSettings();
  if (!G.built) {
    sel.innerHTML = [...Matchups.CIVS]
      .sort((a, b) => a.name.localeCompare(b.name, 'it'))
      .map((c) => `<option value="${c.id}">${esc(c.name)}</option>`)
      .join('');
    $('mxRank').innerHTML = RANK_LEVELS.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
    G.built = true;
  }
  sel.value = me.id;
  $('mxRank').value = m.rankLevel;
  $('mxRank').disabled = !m.useData;
  $('mxUseData').checked = m.useData;
  const { list } = renderGalaxyOnly();
  renderPlan(me, list);
  renderSource();
}

function selectRival(id) {
  G.sel = G.sel === id ? null : id;
  renderGalaxy();
}

$('mxCiv').addEventListener('change', (e) => {
  mxSettings().civ = e.target.value;
  saveSettings();
  renderGalaxy();
});

$('mxRank').addEventListener('change', (e) => {
  mxSettings().rankLevel = e.target.value;
  saveSettings();
  G.stats = null; // la lega precedente non vale più
  renderGalaxy();
  loadStats();
});

$('mxUseData').addEventListener('change', (e) => {
  mxSettings().useData = e.target.checked;
  saveSettings();
  renderGalaxy();
  if (e.target.checked) loadStats();
});

// All'apertura: disegna subito (con la cache o la stima), poi i dati: il processo principale
// risponde dalla cache e riscarica solo se è più vecchia di 24 ore.
document.querySelector('.nav button[data-tab="matchup"]').addEventListener('click', () => {
  renderGalaxy();
  loadStats();
});

// L'animazione delle orbite si ferma quando la finestra non è in primo piano (niente lavoro durante la partita).
window.addEventListener('blur', () => document.body.classList.add('win-blur'));
window.addEventListener('focus', () => document.body.classList.remove('win-blur'));
