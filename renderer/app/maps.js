// Mappe: il pool classificato di ogni modalità (1v1, 2v2, 3v3, 4v4) con i soli dati reali di AoE4 World —
// come rende la tua civiltà su ogni mappa, quali civiltà la mappa favorisce, durata tipica delle partite —
// più le tue note per mappa. Le mappe di AoE4 si generano a caso a ogni partita: niente disposizioni stimate.
// Usa le globali di app.js (S, $, esc, api, saveSettings, debounce, isFresh, blobAll), extras.js (cleanErr),
// matchups.js (Matchups), galaxy.js (pct, fmtInt, fmtMin, ago, myCiv, mxSettings, RANK_LEVELS), tiers.js (Tiers),
// tierlist.js (TL_MODES, modeLong, leagueName, flagImg, gradeBadge) e mapstats.js (MapStats).

// images: nome della mappa → immagine (uguale in tutte le modalità); imgAsked: nomi già chiesti
const MP = { data: {}, overall: {}, civs: {}, pool: {}, images: {}, imgAsked: new Set(), loading: {}, sel: null };
const MP_DAY = 24 * 60 * 60 * 1000;

const MP_SORTS = [
  ['delta', 'Favorite qui', 'Chi rende di più su questa mappa rispetto alla propria media'],
  ['wr', 'Più forti', 'Win rate su questa mappa'],
  ['share', 'Più giocate', 'Quota delle partite giocate su questa mappa'],
];

function mpSettings() {
  S.settings.maps ||= {};
  const m = S.settings.maps;
  m.mode ??= 'rm_solo';
  m.rankLevel ??= '';
  m.showAll ??= false;
  m.atlas ||= {};
  if (!MapStats.SORTS.includes(m.sort)) m.sort = 'delta';
  // campi della vecchia mappa interattiva (pannello risorse, stile e filtri dei marker): non servono più
  for (const k of ['panel', 'style', 'visible', 'iconMode']) delete m[k];
  return m;
}

const mpKey = () => `${mpSettings().mode}:${mpSettings().rankLevel}`;
const mpCivData = (id) => MP.civs[`${mpKey()}:${id}`];
const mpOverall = () => MP.overall[mpKey()];
const mpSigned = (x) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(1).replace('.', ',');
const mpTone = (d) => (d === null ? '' : d >= 1 ? 'up' : d <= -1 ? 'down' : 'flat');

// Aggiorna un contenitore solo se l'HTML è cambiato: niente immagini che lampeggiano né menu che si chiudono
function mpSet(el, html) {
  if (el._html === html) return;
  el._html = html;
  el.innerHTML = html;
}

// ---------------------------------------------------------------------
// Caricamento dati AoE4 World
// ---------------------------------------------------------------------

async function mpLoad(force = false) {
  const { mode, rankLevel } = mpSettings();
  const key = mpKey();
  mpLoadOverall(force);
  if (MP.loading[key]) return; // il caricamento in corso farà anche i passi successivi
  if (force || !isFresh(MP.data[key])) {
    MP.loading[key] = true;
    mpRender();
    MP.data[key] = await api.invoke('tier:data', { kind: 'maps', mode, rankLevel, force }).catch((e) => ({ error: cleanErr(e) }));
    MP.loading[key] = false;
  }
  if (mpKey() !== key) return;
  mpRender();
  mpLoadImages();
  mpLoadPool(force);
  if (MP.sel) mpLoadCivs(MP.sel, force);
}

// Win rate medio delle civiltà nella modalità: serve a dire chi rende più o meno del solito su una mappa
async function mpLoadOverall(force = false) {
  const { mode, rankLevel } = mpSettings();
  const key = mpKey();
  const cur = MP.overall[key];
  if (cur?.loading || (!force && isFresh(cur))) return;
  MP.overall[key] = { ...cur, loading: true };
  MP.overall[key] = await api.invoke('tier:data', { kind: 'civs', mode, rankLevel, force }).catch((e) => ({ ...cur, error: cleanErr(e) }));
  if (mpKey() === key) mpRender();
}

// Immagini delle mappe mostrate (e delle mappe del confronto) che non sono ancora state chieste
async function mpLoadImages() {
  const names = [...new Set([...visibleMaps(), ...mpPoolMaps()].map((m) => m.name))].filter((n) => !MP.imgAsked.has(n));
  if (!names.length) return;
  names.forEach((n) => MP.imgAsked.add(n));
  const res = await api.invoke('tier:data', { kind: 'mapImages', names }).catch((e) => ({ images: {}, error: cleanErr(e) }));
  const got = Object.keys(res.images || {});
  Object.assign(MP.images, blobAll(res.images));
  // elenco delle immagini non scaricato: si riprova alla prossima apertura della scheda
  if (!got.length && res.error) names.forEach((n) => MP.imgAsked.delete(n));
  if (got.length) mpRender();
}

async function mpLoadCivs(mapId, force = false) {
  const { mode, rankLevel } = mpSettings();
  const key = `${mode}:${rankLevel}:${mapId}`;
  if (MP.civs[key] && !force) return;
  MP.civs[key] = { ...MP.civs[key], loading: true }; // i dati vecchi restano visibili durante l'aggiornamento
  mpRender();
  MP.civs[key] = await api.invoke('tier:data', { kind: 'mapCivs', mode, rankLevel, mapId, force }).catch((e) => ({ error: cleanErr(e) }));
  mpRender();
}

// Win rate su tutte le mappe del confronto (pool): il processo principale le scarica una alla volta
async function mpLoadPool(force = false) {
  const { mode, rankLevel } = mpSettings();
  const key = mpKey();
  const maps = mpPoolMaps();
  const st = MP.pool[key];
  if (!maps.length || st?.loading || (!force && st?.at && Date.now() - st.at < MP_DAY)) return;
  MP.pool[key] = { loading: true };
  mpRender();
  const res = await api.invoke('tier:data', { kind: 'mapCivsMany', mode, rankLevel, ids: maps.map((m) => m.id), force }).catch((e) => ({ error: cleanErr(e) }));
  for (const [id, d] of Object.entries(res?.maps || {})) MP.civs[`${key}:${id}`] = d;
  MP.pool[key] = res?.error ? { error: res.error } : { at: Date.now() };
  if (mpKey() === key) mpRender();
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

// Mappe su cui confrontare la tua civiltà e la durata: il pool attuale o, se manca, le più giocate della patch
function mpPoolMaps() {
  const { inPool, others, hasPool } = mapList();
  return hasPool ? inPool : [...others].sort((a, b) => b.games - a.games).slice(0, 12);
}
const mpPoolLabel = () => (mapList().hasPool ? 'del pool' : 'più giocate');

// La tua civiltà sulle mappe indicate (solo quelle di cui ci sono già i dati)
function mpMine(maps) {
  const statsById = {};
  for (const m of maps) {
    const d = mpCivData(m.id);
    if (d?.civs) statsById[m.id] = d;
  }
  const known = maps.filter((m) => statsById[m.id]);
  return MapStats.civOnMaps(myCiv().api, known, statsById, mpOverall()).filter((r) => r.wr !== null);
}

const notesOf = (name) => mpSettings().atlas[name]?.notes || '';

// ---------------------------------------------------------------------
// Render: filtri, striscia delle mappe, la tua civiltà sul pool
// ---------------------------------------------------------------------

function mapImg(m, cls = '') {
  const src = MP.images[m.name];
  return src ? `<img class="mp-img ${cls}" src="${src}" alt="">` : `<div class="mp-img ph ${cls}"><span>${esc(m.name.slice(0, 1))}</span></div>`;
}

function mpFiltersHtml() {
  const s = mpSettings();
  const me = myCiv();
  const civs = [...Matchups.CIVS].sort((a, b) => a.name.localeCompare(b.name, 'it'));
  return `<div class="tl-filter"><span class="tl-flabel">Modalità</span>
      <div class="mx-seg tl-seg">${TL_MODES.map(([v, l]) => `<button data-mode="${v}" class="${v === s.mode ? 'on' : ''}" aria-pressed="${v === s.mode}">${l}</button>`).join('')}</div></div>
    <label class="inline tl-filter">Lega <select id="mpRank">${RANK_LEVELS.map(([v, l]) => `<option value="${esc(v)}" ${v === s.rankLevel ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
    <label class="inline tl-filter" title="La stessa di Matchup Galaxy">La tua civiltà <select id="mpCiv">${civs.map((c) => `<option value="${c.id}" ${c.id === me.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
    <label class="inline mx-toggle" title="Mostra anche le mappe giocate in questa patch ma non più nel pool"><input type="checkbox" id="mpAll" ${s.showAll ? 'checked' : ''}> Fuori pool</label>`;
}

function stripCard(m, outOfPool, r) {
  const me = myCiv();
  const badge =
    r && r.wr !== null
      ? `<span class="mp-chip-me ${mpTone(r.delta)}" title="${esc(me.name)} su ${esc(m.name)}: ${pct(r.wr)}${r.delta === null ? '' : `, ${mpSigned(r.delta)} rispetto alla sua media`}">${r.delta === null ? pct(r.wr) : mpSigned(r.delta)}</span>`
      : '';
  return `<button class="mp-chipcard ${MP.sel === m.id ? 'sel' : ''} ${outOfPool ? 'out' : ''}" data-map="${m.id}" aria-pressed="${MP.sel === m.id}">
    ${mapImg(m)}${badge}
    <span class="mp-chip-name">${esc(m.name)}</span>
    <span class="mp-chip-meta">${m.poolShare !== undefined ? `${Math.round(m.poolShare)}%` : 'fuori pool'}${notesOf(m.name) ? ' · 📝' : ''}</span>
  </button>`;
}

function stripHtml() {
  const { inPool, others, hasPool } = mapList();
  const data = MP.data[mpKey()];
  if (!data?.maps) return MP.loading[mpKey()] ? '<div class="tl-empty mp-strip-empty"><div class="tl-spinner"></div>Caricamento delle mappe…</div>' : '<div class="tl-empty mp-strip-empty">Nessun dato da mostrare.</div>';
  const first = hasPool ? inPool : others;
  const mine = new Map(mpMine(visibleMaps()).map((r) => [r.map.id, r]));
  return `<div class="mp-strip-head"><span>${hasPool ? `Pool classificato ${modeLong(mpSettings().mode)}` : 'Mappe della patch'}</span><em>${first.length} mappe${mine.size ? ` · in alto a destra: ${esc(myCiv().name)} rispetto alla sua media` : ''}</em></div>
    <div class="mp-strip-row">${first.map((m) => stripCard(m, false, mine.get(m.id))).join('')}${
      hasPool && mpSettings().showAll && others.length ? `<span class="mp-strip-sep">Fuori pool</span>${others.map((m) => stripCard(m, true, mine.get(m.id))).join('')}` : ''
    }</div>`;
}

function mpYourRow(r) {
  return `<button class="mp-yrow" data-map="${r.map.id}">
    ${mapImg(r.map, 'xs')}
    <span class="grow"><b>${esc(r.map.name)}</b><span class="muted tl-small">${fmtInt(r.games)} partite${r.few ? ' · pochi dati' : ''}</span></span>
    <span class="mp-wr">${pct(r.wr)}</span>
    <span class="mp-delta ${mpTone(r.delta)}">${r.delta === null ? '–' : mpSigned(r.delta)}</span>
  </button>`;
}

// Come rende la tua civiltà su ogni mappa del pool: dove giocarla volentieri e quali mappe escludere
function mpYoursHtml() {
  if (!MP.data[mpKey()]?.maps) return '';
  const me = myCiv();
  const maps = mpPoolMaps();
  const st = MP.pool[mpKey()];
  const rows = mpMine(maps);
  const head = (sub) => `<div class="mp-yours-head">${flagImg(me, 'lg')}
      <div class="grow"><h2>${esc(me.name)} sulle mappe ${mpPoolLabel()}</h2><p class="muted tl-small">${sub}</p></div></div>`;
  if (!rows.length) {
    if (st?.error) return `<div class="mp-card mp-yours">${head(`Dati non disponibili: ${esc(st.error)}`)}</div>`;
    if (!maps.length) return '';
    return `<div class="mp-card mp-yours">${head(`<span class="tl-spinner sm"></span> Carico il win rate di ${esc(me.name)} sulle ${maps.length} mappe…`)}</div>`;
  }
  const base = MapStats.baseOf(mpOverall(), me.api);
  const n = Math.min(3, Math.floor(rows.length / 2));
  const sub = `Win rate ${modeLong(mpSettings().mode)} su ogni mappa e differenza dalla sua media${base === null ? '' : ` (${pct(base)})`}, ${leagueName(mpSettings().rankLevel)}.${
    st?.loading ? ` Carico le altre mappe (${rows.length}/${maps.length})…` : ''
  }`;
  const cols = n
    ? `<div class="mp-yours-cols">
        <div class="mx-sec do"><h3><span>▲</span>Dove rende di più</h3>${rows.slice(0, n).map(mpYourRow).join('')}</div>
        <div class="mx-sec avoid" title="Utile per scegliere quali mappe escludere in classificata"><h3><span>▼</span>Dove rende di meno</h3>${rows.slice(-n).reverse().map(mpYourRow).join('')}</div>
      </div>`
    : '';
  const all = n ? `<details class="mp-all"><summary>Tutte le ${rows.length} mappe, dalla migliore</summary>${rows.map(mpYourRow).join('')}</details>` : rows.map(mpYourRow).join('');
  return `<div class="mp-card mp-yours">${head(sub)}${cols}${all}</div>`;
}

// ---------------------------------------------------------------------
// Render: mappa scelta (scheda, note, civiltà)
// ---------------------------------------------------------------------

function mpDurText(d) {
  const min = Math.round(Math.abs(d.diff) / 60);
  const ref = `media delle mappe ${mpPoolLabel()}: ${fmtMin(d.avg)}`;
  if (min < 1) return `Durata in linea con le altre mappe (${ref}).`;
  return `Partite più ${d.diff > 0 ? 'lunghe' : 'corte'} di ${min} min rispetto alle altre mappe (${ref}).`;
}

function mpHeroHtml(m) {
  const s = mpSettings();
  const d = mpCivData(m.id);
  const rows = d?.civs ? MapStats.civRows(d, mpOverall(), Matchups.CIVS) : [];
  const best = MapStats.sortRows(rows, 'wr')[0]?.civ || Matchups.CIVS.find((c) => c.api === m.best);
  const dur = MapStats.durationVsPool(m, mpPoolMaps());
  return `<div class="mp-hero">
    ${mapImg(m, 'lg')}
    <div class="mp-hero-text">
      <nav class="mp-crumb" aria-label="Percorso">${modeLong(s.mode)} · ${m.poolShare !== undefined ? `<span class="mp-pool">pool ${Math.round(m.poolShare)}%</span>` : 'fuori pool'}</nav>
      <h2 class="mp-title">${esc(m.name)}</h2>
      <div class="mp-stats">
        ${m.games ? `<div><b>${fmtInt(m.games)}</b><span>partite</span></div>` : ''}
        ${m.duration ? `<div><b>${fmtMin(m.duration)}</b><span>durata mediana</span></div>` : ''}
        ${best ? `<div class="mp-stat-best">${flagImg(best)}<span><b>${esc(best.name)}</b><span>miglior win rate</span></span></div>` : ''}
      </div>
      ${dur ? `<p class="mp-dur">${mpDurText(dur)}</p>` : ''}
    </div>
  </div>`;
}

function mpNotesHtml(m) {
  return `<label class="mp-notes-l" for="mpNotes">Le tue note su ${esc(m.name)}</label>
    <textarea id="mpNotes" rows="7" maxlength="4000" placeholder="Dove trovi oro e pietra, reliquie, punti caldi, build che funzionano su questa mappa…">${esc(notesOf(m.name))}</textarea>
    <p class="muted tl-small">Le note restano salvate sul tuo computer, una per mappa.</p>`;
}

function mpCivPanelHtml(m) {
  const s = mpSettings();
  const head = `<div class="mp-phead"><h2>Civiltà su ${esc(m.name)}</h2>
    <div class="mx-seg mp-sort" role="group" aria-label="Ordina">${MP_SORTS.map(
      ([k, l, t]) => `<button data-sort="${k}" class="${s.sort === k ? 'on' : ''}" aria-pressed="${s.sort === k}" title="${esc(t)}">${l}</button>`
    ).join('')}</div></div>`;
  const d = mpCivData(m.id);
  if (!d?.civs) {
    if (d?.error) return `${head}<p class="muted tl-small">Civiltà non disponibili: ${esc(d.error)}</p>`;
    return `${head}<div class="tl-empty mp-small-empty"><div class="tl-spinner"></div>Carico le civiltà su questa mappa…</div>`;
  }
  const all = MapStats.civRows(d, mpOverall(), Matchups.CIVS);
  if (!all.length) return `${head}<p class="muted tl-small">Nessuna partita registrata su questa mappa.</p>`;
  const rows = MapStats.sortRows(all, s.sort);
  const byWr = MapStats.sortRows(all, 'wr');
  const me = myCiv();
  const mine = all.find((r) => r.civ.id === me.id);
  const grade = (r) => Tiers.gradeWr(r.wr);
  const share = (x) => (x > 0 && x < 1 ? '<1%' : `${Math.round(x)}%`);
  const row = (r, i) => `<div class="mp-crow ${r.civ.id === me.id ? 'me' : ''} ${r.few ? 'few' : ''}">
      <span class="mp-rank">${i + 1}</span>${flagImg(r.civ)}<span class="grow">${esc(r.civ.name)}</span>
      <span class="mp-wr">${pct(r.wr)}</span>
      <span class="mp-delta ${mpTone(r.delta)}" title="${r.base === null ? '' : `Media della civiltà: ${pct(r.base)}`}">${r.delta === null ? '–' : mpSigned(r.delta)}</span>
      <span class="mp-share" title="${fmtInt(r.games)} partite">${share(r.share)}</span>
      ${gradeBadge(grade(r))}
    </div>`;
  const mineCard = mine
    ? `<div class="mp-mine g${grade(mine)}">
        ${flagImg(mine.civ, 'lg')}
        <div class="grow"><div class="muted tl-small">La tua civiltà su ${esc(m.name)}</div>
          <b>${esc(mine.civ.name)}: ${pct(mine.wr)}${mine.delta === null ? '' : ` <span class="mp-delta ${mpTone(mine.delta)}">${mpSigned(mine.delta)}</span>`}</b>
          <div class="muted tl-small">${byWr.indexOf(mine) + 1}ª su ${all.length} · ${fmtInt(mine.games)} partite${mine.few ? ' · pochi dati' : ''}</div></div>
        ${gradeBadge(grade(mine))}
      </div>`
    : '';
  return `${head}${mineCard}
    <div class="mp-cols muted"><span class="grow">Civiltà</span><span>Win rate</span><span>vs media</span><span>Quota</span></div>
    <div class="mp-clist">${rows.map(row).join('')}</div>
    <p class="muted tl-small">Win rate ${modeLong(s.mode)} su questa mappa, ${leagueName(s.rankLevel)} (AoE4 World); con poche partite si avvicina al 50%.
      <b>vs media</b>: differenza dal win rate della civiltà su tutte le mappe (con pochi dati tende a 0). <b>Quota</b>: partite giocate con quella civiltà su questa mappa.${
        d.loading ? ' Aggiorno…' : ''
      }</p>`;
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
  // selezione: resta sulla mappa scelta se è ancora in elenco, altrimenti la prima del pool
  const list = visibleMaps();
  if (!list.some((m) => m.id === MP.sel)) MP.sel = list[0]?.id ?? null;

  mpSet($('mpFilters'), mpFiltersHtml());
  mpSet(
    $('mpSource'),
    `<div class="grow">${mpSource()}</div>
    <button class="btn sm" id="mpRefresh" ${MP.loading[mpKey()] ? 'disabled' : ''} title="Riscarica i dati da AoE4 World (al massimo ogni 10 minuti)">↻ Aggiorna</button>`
  );
  mpSet($('mpStrip'), stripHtml());
  mpSet($('mpYours'), mpYoursHtml());

  const view = $('mpView');
  const m = MP.sel ? findMap(MP.sel) : null;
  if (!m) {
    view.dataset.map = '';
    mpSet(view, '');
    return;
  }
  // le note si ridisegnano solo cambiando mappa: così chi scrive non perde il cursore
  if (view.dataset.map !== String(m.id) || !$('mpHero')) {
    view.dataset.map = String(m.id);
    view._html = null;
    view.innerHTML = `<div class="mp-view">
      <div class="mp-left">
        <div class="mp-card" id="mpHero"></div>
        <div class="mp-card mp-notes">${mpNotesHtml(m)}</div>
      </div>
      <aside class="mp-card mp-panel" id="mpCivPanel"></aside>
    </div>`;
  }
  mpSet($('mpHero'), mpHeroHtml(m));
  mpSet($('mpCivPanel'), mpCivPanelHtml(m));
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
    // dal riquadro della tua civiltà la scheda della mappa può essere fuori vista: portala in alto
    const view = $('mpView');
    if (view.getBoundingClientRect().top > window.innerHeight - 160) view.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else if (b.dataset.mode) {
    s.mode = b.dataset.mode;
    saveSettings();
    mpRender();
    mpLoad();
  } else if (b.id === 'mpRefresh') {
    mpLoad(true);
  } else if (b.dataset.sort) {
    s.sort = b.dataset.sort;
    saveSettings();
    mpRender();
  }
});

$('tab-maps').addEventListener('change', (e) => {
  const s = mpSettings();
  if (e.target.id === 'mpRank') {
    s.rankLevel = e.target.value;
    saveSettings();
    mpRender();
    mpLoad();
  } else if (e.target.id === 'mpAll') {
    s.showAll = e.target.checked;
    saveSettings();
    mpRender();
    mpLoadImages();
    if (MP.sel) mpLoadCivs(MP.sel);
  } else if (e.target.id === 'mpCiv') {
    mxSettings().civ = e.target.value; // la stessa civiltà di Matchup Galaxy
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
  mpSet($('mpStrip'), stripHtml()); // aggiorna l'indicatore 📝 senza toccare le note
}, 400);

$('tab-maps').addEventListener('input', (e) => {
  if (e.target.id !== 'mpNotes') return;
  const m = findMap(MP.sel);
  if (m) saveNotes(m.name, e.target.value);
});

document.querySelector('.nav button[data-tab="maps"]').addEventListener('click', () => {
  mpRender();
  mpLoad(); // dalla cache se i dati hanno meno di 24 ore
});
