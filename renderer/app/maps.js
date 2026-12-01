// Mappe: pool classificato (dati AoE4 World), mappa interattiva con la disposizione tipica stimata,
// inventario delle risorse, civiltà per mappa e note personali — tutto in un'unica schermata.
// La modalità (1v1, 2v2, 3v3, 4v4) decide pool, statistiche e formato della mappa interattiva.
// Usa le globali di app.js (S, $, esc, api, saveSettings, debounce), extras.js (cleanErr), matchups.js (Matchups),
// tiers.js (Tiers), galaxy.js (pct, fmtInt, fmtMin, ago, myCiv, RANK_LEVELS), tierlist.js (TL_MODES, modeLong,
// leagueName, flagImg, gradeBadge) e mapguide/* (MGResources, MGSchema, MGLayout, MGProfiles, MapCanvas,
// FilterBar, InventoryPanel).

const MP = { data: {}, civs: {}, images: {}, loading: {}, imgLoading: {}, layouts: {}, sel: null };

const PANELS = [
  ['resources', 'Risorse'],
  ['civs', 'Civiltà'],
  ['notes', 'Note'],
];

function mpSettings() {
  S.settings.maps ||= {};
  const m = S.settings.maps;
  m.mode ??= 'rm_solo';
  m.rankLevel ??= '';
  m.showAll ??= false;
  m.atlas ||= {};
  m.panel ??= 'resources';
  // stile dei marker: realistico (predefinito), icone o punti; il vecchio iconMode viene convertito
  if (!['real', 'icons', 'dots'].includes(m.style)) m.style = 'real';
  delete m.iconMode;
  if (!Array.isArray(m.visible)) m.visible = [...MGResources.CATEGORIES];
  return m;
}

const mpKey = () => `${mpSettings().mode}:${mpSettings().rankLevel}`;
const mpFormat = () => MGResources.MODE_FORMAT[mpSettings().mode] || '1v1';

// ---------------------------------------------------------------------
// Caricamento dati AoE4 World
// ---------------------------------------------------------------------

async function mpLoad(force = false) {
  const { mode, rankLevel } = mpSettings();
  const key = mpKey();
  if (MP.loading[key]) return;
  if (!force && isFresh(MP.data[key])) {
    mpLoadImages(mode);
    return;
  }
  MP.loading[key] = true;
  mpRender();
  MP.data[key] = await api.invoke('tier:data', { kind: 'maps', mode, rankLevel, force }).catch((e) => ({ error: cleanErr(e) }));
  MP.loading[key] = false;
  if (force) MP.civs = {};
  if (mpKey() === key) mpRender();
  mpLoadImages(mode);
  if (MP.sel) mpLoadCivs(MP.sel, force);
}

async function mpLoadImages(mode) {
  if (MP.imgLoading[mode] || MP.images[mode]) return;
  MP.imgLoading[mode] = true;
  const res = await api.invoke('tier:data', { kind: 'mapImages', mode }).catch(() => ({ images: {} }));
  MP.images[mode] = blobAll(res.images);
  MP.imgLoading[mode] = false;
  if (mpSettings().mode === mode) mpRender();
}

async function mpLoadCivs(mapId, force = false) {
  const { mode, rankLevel } = mpSettings();
  const key = `${mode}:${rankLevel}:${mapId}`;
  if (MP.civs[key] && !force) return;
  MP.civs[key] = { loading: true };
  if (mpSettings().panel === 'civs') mpRender();
  MP.civs[key] = await api.invoke('tier:data', { kind: 'mapCivs', mode, rankLevel, mapId, force }).catch((e) => ({ error: cleanErr(e) }));
  if (mpSettings().panel === 'civs') mpRender();
}

// ---------------------------------------------------------------------
// Dati combinati
// ---------------------------------------------------------------------

function mapList() {
  const data = MP.data[mpKey()];
  const stats = data?.maps || [];
  const pool = data?.pool || [];
  const sample = pool.reduce((a, m) => a + m.games, 0);
  const byId = new Map(stats.map((m) => [m.id, m]));
  const inPool = pool.map((p) => ({ ...(byId.get(p.id) || { id: p.id, name: p.name, games: 0 }), poolShare: sample ? (p.games / sample) * 100 : 0 }));
  const poolIds = new Set(pool.map((p) => p.id));
  const others = stats.filter((m) => !poolIds.has(m.id));
  return { inPool, others, hasPool: pool.length > 0 };
}

function visibleMaps() {
  const { inPool, others, hasPool } = mapList();
  return hasPool ? (mpSettings().showAll ? [...inPool, ...others] : inPool) : others;
}
const findMap = (id) => {
  const { inPool, others } = mapList();
  return [...inPool, ...others].find((m) => m.id === id);
};

// Disposizione tipica (generata e validata una volta per mappa + formato)
function layoutOf(name) {
  const key = `${name}|${mpFormat()}`;
  if (!MP.layouts[key]) {
    const data = MGLayout.generate(name, mpFormat());
    const v = MGSchema.validate(data);
    MP.layouts[key] = v.ok ? { data } : { error: v.errors.slice(0, 3).join('; ') };
  }
  return MP.layouts[key];
}

const notesOf = (name) => mpSettings().atlas[name]?.notes || '';

// ---------------------------------------------------------------------
// Render: striscia delle mappe
// ---------------------------------------------------------------------

function mapImg(m, cls = '') {
  const src = MP.images[mpSettings().mode]?.[m.name];
  return src ? `<img class="mp-img ${cls}" src="${src}" alt="">` : `<div class="mp-img ph ${cls}"><span>${esc(m.name.slice(0, 1))}</span></div>`;
}

function stripCard(m, outOfPool) {
  return `<button class="mp-chipcard ${MP.sel === m.id ? 'sel' : ''} ${outOfPool ? 'out' : ''}" data-map="${m.id}" aria-pressed="${MP.sel === m.id}">
    ${mapImg(m)}
    <span class="mp-chip-name">${esc(m.name)}</span>
    <span class="mp-chip-meta">${m.poolShare !== undefined ? `${Math.round(m.poolShare)}%` : 'fuori pool'}${notesOf(m.name) ? ' · 📝' : ''}</span>
  </button>`;
}

function stripHtml() {
  const { inPool, others, hasPool } = mapList();
  const data = MP.data[mpKey()];
  if (!data?.maps) return MP.loading[mpKey()] ? '<div class="tl-empty mp-strip-empty"><div class="tl-spinner"></div>Caricamento delle mappe…</div>' : '<div class="tl-empty mp-strip-empty">Nessun dato da mostrare.</div>';
  const first = hasPool ? inPool : others;
  return `<div class="mp-strip-head"><span>${hasPool ? `Pool classificato ${modeLong(mpSettings().mode)}` : 'Mappe della patch'}</span><em>${first.length} mappe</em></div>
    <div class="mp-strip-row">${first.map((m) => stripCard(m, false)).join('')}${
      hasPool && mpSettings().showAll && others.length ? `<span class="mp-strip-sep">Fuori pool</span>${others.map((m) => stripCard(m, true)).join('')}` : ''
    }</div>`;
}

// ---------------------------------------------------------------------
// Render: pannello
// ---------------------------------------------------------------------

function civRanking(m) {
  const { mode, rankLevel } = mpSettings();
  const d = MP.civs[`${mode}:${rankLevel}:${m.id}`];
  if (!d || d.loading) return '<div class="tl-empty mp-small-empty"><div class="tl-spinner"></div>Carico le civiltà su questa mappa…</div>';
  if (d.error && !d.civs) return `<p class="muted tl-small">Civiltà non disponibili: ${esc(d.error)}</p>`;
  const rows = Tiers.civTier(d, Matchups.CIVS);
  if (!rows.length) return '<p class="muted tl-small">Nessuna partita registrata su questa mappa.</p>';
  const me = myCiv();
  const mine = rows.find((r) => r.civ.id === me.id);
  const row = (r, i) => `<div class="mp-crow ${r.civ.id === me.id ? 'me' : ''} ${r.few ? 'few' : ''}">
      <span class="mp-rank">${i + 1}</span>${flagImg(r.civ)}<span class="grow">${esc(r.civ.name)}</span>
      <span class="mp-wr">${pct(r.wr)}</span>${gradeBadge(r.grade)}
    </div>`;
  const ranked = rows.map((r, i) => ({ r, i }));
  return `${
    mine
      ? `<div class="mp-mine g${mine.grade}">
          ${flagImg(mine.civ, 'lg')}
          <div class="grow"><div class="muted tl-small">La tua civiltà su ${esc(m.name)}</div>
            <b>${esc(mine.civ.name)}: ${pct(mine.wr)}</b>
            <div class="muted tl-small">${rows.indexOf(mine) + 1}ª su ${rows.length} · ${fmtInt(mine.games)} partite${mine.few ? ' · pochi dati' : ''}</div></div>
          ${gradeBadge(mine.grade)}
        </div>`
      : ''
  }
    <div class="mx-sec do"><h3><span>▲</span>Le più forti qui</h3>${ranked.slice(0, 5).map(({ r, i }) => row(r, i)).join('')}</div>
    <div class="mx-sec avoid"><h3><span>▼</span>Le più deboli qui</h3>${ranked.slice(-5).map(({ r, i }) => row(r, i)).join('')}</div>
    <details class="mp-all"><summary>Tutte le ${rows.length} civiltà</summary>${ranked.map(({ r, i }) => row(r, i)).join('')}</details>
    <p class="muted tl-small">Win rate ${modeLong(mode)} su questa mappa, ${leagueName(rankLevel)} (AoE4 World). Con poche partite il valore è avvicinato al 50%.</p>`;
}

function panelHtml(m, layout) {
  const s = mpSettings();
  const data = layout.data;
  const best = Matchups.CIVS.find((c) => c.api === m.best);
  const generic = !MGProfiles.has(m.name);
  const body =
    s.panel === 'civs'
      ? civRanking(m)
      : s.panel === 'notes'
        ? `<label class="mp-notes-l" for="mpNotes">Le tue note su ${esc(m.name)}</label>
           <textarea id="mpNotes" rows="12" maxlength="4000" placeholder="Dove trovi oro e pietra, reliquie, punti caldi, build che funzionano su questa mappa…">${esc(notesOf(m.name))}</textarea>
           <p class="muted tl-small">Le note restano salvate sul tuo computer, una per mappa.</p>`
        : `${FilterBar.render({ data, visible: new Set(s.visible), style: s.style })}${InventoryPanel.render(data)}`;
  return `<div class="mp-phead">
      <nav class="mp-crumb" aria-label="Percorso">${MGResources.LABELS.type[data.type]} · ${data.format}${m.poolShare !== undefined ? ` · <span class="mp-pool">pool ${Math.round(m.poolShare)}%</span>` : ' · fuori pool'}</nav>
      <h2 class="mp-title">${esc(m.name)}</h2>
      <p class="mp-desc">${esc(data.description)}</p>
      <div class="mp-stats">
        ${m.games ? `<div><b>${fmtInt(m.games)}</b><span>partite</span></div>` : ''}
        ${m.duration ? `<div><b>${fmtMin(m.duration)}</b><span>durata tipica</span></div>` : ''}
        ${best ? `<div class="mp-stat-best">${flagImg(best)}<span><b>${esc(best.name)}</b><span>miglior win rate</span></span></div>` : ''}
      </div>
      ${generic ? '<p class="mp-warn">Mappa senza profilo dedicato: la disposizione è quella standard.</p>' : ''}
    </div>
    <div class="mx-seg mp-tabs" role="tablist">${PANELS.map(([k, l]) => `<button role="tab" data-panel="${k}" class="${s.panel === k ? 'on' : ''}" aria-selected="${s.panel === k}">${l}</button>`).join('')}</div>
    <div class="mp-pbody">${body}</div>`;
}

function viewHtml() {
  const m = MP.sel ? findMap(MP.sel) : null;
  if (!m) return '';
  const layout = layoutOf(m.name);
  if (layout.error) return `<div class="tl-empty">Disposizione non valida per ${esc(m.name)}: ${esc(layout.error)}</div>`;
  const s = mpSettings();
  const image = MP.images[s.mode]?.[m.name] || null;
  return `<div class="mp-view">
    <div class="mp-stage">
      ${MapCanvas.render({ data: layout.data, visible: new Set(s.visible), style: s.style, image })}
      <div class="mp-badge" title="Le mappe di AoE4 si generano a caso a ogni partita: questa è la disposizione tipica stimata dal profilo della mappa, non una partita reale. Statistiche e civiltà sono invece dati reali di AoE4 World.">◈ Disposizione tipica stimata</div>
      <div class="mp-legend">${layout.data.players
        .map((p, i) => `<span><i style="background:${MGResources.PLAYER_COLORS[p.color]}"></i>G${i + 1}</span>`)
        .join('')}</div>
    </div>
    <aside class="mp-panel">${panelHtml(m, layout)}</aside>
  </div>`;
}

// ---------------------------------------------------------------------
// Render complessivo
// ---------------------------------------------------------------------

function mpSource() {
  const data = MP.data[mpKey()];
  const { mode, rankLevel } = mpSettings();
  if (MP.loading[mpKey()] && !data?.fetchedAt) return `<span class="mx-src">Caricamento…</span> Scarico mappe e pool da AoE4 World.`;
  if (!data?.fetchedAt) return `<span class="mx-src err">Dati non disponibili</span> ${esc(data?.error || '')}`;
  const pool = data.pool
    ? `pool dalle ultime ${data.pool.reduce((a, m) => a + m.games, 0)} partite classificate`
    : `<span class="mx-src-err">pool non disponibile${data.poolError ? ': ' + esc(data.poolError) : ''}</span>`;
  return `<span class="mx-src data">AoE4 World</span> Mappe ${modeLong(mode)}, ${leagueName(rankLevel)}, patch attuali · ${pool} · aggiornati ${ago(data.fetchedAt)}${MP.loading[mpKey()] ? ' · aggiorno…' : ''}
    ${data.error ? '<div class="mx-src-err">Ultimo aggiornamento non riuscito: uso la copia salvata.</div>' : ''}`;
}

function mpRender() {
  if (!S.settings) return;
  const s = mpSettings();
  // selezione: resta sulla mappa scelta se è ancora in elenco, altrimenti la prima del pool
  const list = visibleMaps();
  if (!list.some((m) => m.id === MP.sel)) MP.sel = list[0]?.id ?? null;

  $('mpFilters').innerHTML = `<div class="tl-filter"><span class="tl-flabel">Modalità</span>
      <div class="mx-seg tl-seg">${TL_MODES.map(([v, l]) => `<button data-mode="${v}" class="${v === s.mode ? 'on' : ''}" aria-pressed="${v === s.mode}">${l}</button>`).join('')}</div></div>
    <label class="inline tl-filter">Lega <select id="mpRank">${RANK_LEVELS.map(([v, l]) => `<option value="${esc(v)}" ${v === s.rankLevel ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
    <label class="inline mx-toggle" title="Mostra anche le mappe giocate in questa patch ma non più nel pool"><input type="checkbox" id="mpAll" ${s.showAll ? 'checked' : ''}> Fuori pool</label>`;
  $('mpSource').innerHTML = `<div class="grow">${mpSource()}</div>
    <button class="btn sm" id="mpRefresh" ${MP.loading[mpKey()] ? 'disabled' : ''} title="Riscarica i dati da AoE4 World (al massimo ogni 10 minuti)">↻ Aggiorna</button>`;
  $('mpStrip').innerHTML = stripHtml();

  // non ridisegnare il pannello mentre si scrivono le note (si perderebbe il cursore)
  const view = $('mpView');
  if (document.activeElement?.id === 'mpNotes' && view.dataset.map === String(MP.sel)) return;
  // La mappa disegnata (migliaia di elementi SVG con filtri) si rigenera solo quando cambia quello che mostra:
  // cambiare scheda del pannello o ricevere le civiltà aggiorna solo il pannello laterale.
  const m = MP.sel ? findMap(MP.sel) : null;
  const layout = m && layoutOf(m.name);
  const stage = m && !layout.error ? JSON.stringify([m.name, mpFormat(), s.style, s.visible, MP.images[s.mode]?.[m.name] || '']) : '';
  const panel = view.querySelector('.mp-panel');
  if (stage && view.dataset.stage === stage && panel) {
    view.dataset.map = String(MP.sel);
    panel.innerHTML = panelHtml(m, layout);
    return;
  }
  view.dataset.map = String(MP.sel ?? '');
  view.dataset.stage = stage;
  view.innerHTML = viewHtml();
}

// ---------------------------------------------------------------------
// Eventi
// ---------------------------------------------------------------------

$('tab-maps').addEventListener('click', (e) => {
  const s = mpSettings();
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.map) {
    MP.sel = Number(b.dataset.map);
    mpRender();
    mpLoadCivs(MP.sel);
  } else if (b.dataset.mode) {
    s.mode = b.dataset.mode;
    saveSettings();
    mpRender();
    if (!MP.data[mpKey()]) mpLoad();
    else {
      mpLoadImages(s.mode);
      if (MP.sel) mpLoadCivs(MP.sel);
    }
  } else if (b.id === 'mpRefresh') {
    mpLoad(true);
  } else if (b.dataset.chip) {
    s.visible = [...FilterBar.toggle(new Set(s.visible), b.dataset.chip)];
    saveSettings();
    mpRender();
  } else if (b.dataset.markers) {
    s.style = b.dataset.markers;
    saveSettings();
    mpRender();
  } else if (b.dataset.panel) {
    s.panel = b.dataset.panel;
    saveSettings();
    mpRender();
    if (s.panel === 'civs' && MP.sel) mpLoadCivs(MP.sel);
  }
});

$('tab-maps').addEventListener('change', (e) => {
  const s = mpSettings();
  if (e.target.id === 'mpRank') {
    s.rankLevel = e.target.value;
    saveSettings();
    mpRender();
    if (!MP.data[mpKey()]) mpLoad();
    else if (MP.sel) mpLoadCivs(MP.sel);
  } else if (e.target.id === 'mpAll') {
    s.showAll = e.target.checked;
    saveSettings();
    mpRender();
  }
});

const saveNotes = debounce((name, text) => {
  const s = mpSettings();
  const a = (s.atlas[name] ||= {});
  if (text.trim()) a.notes = text.slice(0, 4000);
  else delete a.notes;
  // i vecchi livelli dell'atlas (oro, pietra…) non si usano più: restano solo le note
  for (const k of Object.keys(a)) if (k !== 'notes') delete a[k];
  if (!Object.keys(a).length) delete s.atlas[name];
  saveSettings();
  $('mpStrip').innerHTML = stripHtml(); // aggiorna l'indicatore 📝 senza toccare il pannello
}, 400);

$('tab-maps').addEventListener('input', (e) => {
  if (e.target.id !== 'mpNotes') return;
  const m = findMap(MP.sel);
  if (m) saveNotes(m.name, e.target.value);
});

document.querySelector('.nav button[data-tab="maps"]').addEventListener('click', () => {
  mpRender();
  mpLoad(); // dalla cache se i dati hanno meno di 24 ore
  if (MP.sel) mpLoadCivs(MP.sel);
});
