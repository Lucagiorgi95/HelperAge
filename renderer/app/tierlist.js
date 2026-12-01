// Tier List: civiltà (1v1 e squadre), unità uniche, età e storia, con dati di AoE4 World.
// Filtri comuni: Modalità (1v1, 2v2, 3v3, 4v4) e Lega, per Civiltà e Storia.
// Usa le globali di app.js (S, $, esc, api, saveSettings), extras.js (cleanErr), matchups.js (Matchups),
// tiers.js (Tiers) e galaxy.js (pct, fmtInt, fmtMin, ago, mxSettings, RANK_LEVELS).

const TL = { data: {}, loading: {}, sel: null };

const TL_TABS = [
  ['civs', 'Civiltà', 'Win rate classificato in 1v1 o a squadre: chi domina la meta e, in 1v1, i suoi counter.'],
  ['units', 'Unità uniche', 'Efficienza delle unità uniche rispetto alle unità standard della stessa classe.'],
  ['ages', 'Età', 'Forza di ogni civiltà per fase di gioco, dal win rate per durata della partita.'],
  ['history', 'Storia', 'Come è cambiato il win rate nelle ultime patch: chi sale e chi scende.'],
];
// [valore API, etichetta breve, descrizione]
const TL_MODES = [
  ['rm_solo', '1v1', '1v1'],
  ['rm_2v2', '2v2', '2 contro 2'],
  ['rm_3v3', '3v3', '3 contro 3'],
  ['rm_4v4', '4v4', '4 contro 4'],
];
const modeLong = (m) => (TL_MODES.find(([v]) => v === m) || TL_MODES[0])[2];
const leagueName = (r) => (RANK_LEVELS.find(([v]) => v === r)?.[1] || 'Tutte le leghe').toLowerCase();
const GRADE_HINT = {
  S: 'Meta',
  A: 'Molto forte',
  B: 'Nella media',
  C: 'Sotto la media',
  D: 'In difficoltà',
};

function tlSettings() {
  S.settings.tierlist ||= {};
  const t = S.settings.tierlist;
  t.tab ??= 'civs';
  t.rankLevel ??= '';
  t.mode ??= 'rm_solo';
  t.age ??= 'feudal';
  // la vecchia lista "Squadre" è ora Civiltà con la modalità a squadre
  if (t.tab === 'team') {
    t.tab = 'civs';
    t.mode = t.team || 'rm_2v2';
  }
  delete t.team;
  if (!TL_MODES.some(([v]) => v === t.mode)) t.mode = 'rm_solo';
  return t;
}

// Chiave del dataset mostrato ora (cambia con lega/modalità)
function tlKey(tab = tlSettings().tab) {
  const t = tlSettings();
  if (tab === 'civs') return `civs:${t.mode}:${t.rankLevel}`;
  if (tab === 'history') return `history:${t.mode}:${t.rankLevel}`;
  return tab;
}

function tlRequest(tab) {
  const t = tlSettings();
  if (tab === 'civs' || tab === 'history') return { kind: tab, mode: t.mode, rankLevel: t.rankLevel };
  return { kind: tab };
}

async function tlLoad(force = false) {
  const { tab, mode, rankLevel } = tlSettings();
  const key = tlKey(tab);
  if (TL.loading[key] || (!force && isFresh(TL.data[key]))) return;
  TL.loading[key] = true;
  tlRender();
  const jobs = [api.invoke('tier:data', { ...tlRequest(tab), force }).catch((e) => ({ error: cleanErr(e) }))];
  // i counter vengono dai matchup, che AoE4 World pubblica solo per il 1v1
  if (tab === 'civs' && mode === 'rm_solo') {
    jobs.push(api.invoke('matchups:stats', { rankLevel, force }).catch((e) => ({ error: cleanErr(e) })));
  }
  const [res, mu] = await Promise.all(jobs);
  TL.data[key] = res;
  if (mu) TL.data[`mu:${rankLevel}`] = mu;
  TL.loading[key] = false;
  if (tlKey() === key) tlRender();
}

// ---------------------------------------------------------------------
// Elementi comuni
// ---------------------------------------------------------------------

const flagImg = (civ, cls = '') =>
  `<img class="tl-flag ${cls}" src="${CivFlags.url(civ.id) || ''}" alt="" title="${esc(civ.name)}">`;

function board(rows, chip) {
  const groups = Tiers.byGrade(rows);
  return `<div class="tl-board">${Tiers.GRADES.map(
    (g) => `<div class="tl-row g${g}">
      <div class="tl-grade"><b>${g}</b><span>${GRADE_HINT[g]}</span></div>
      <div class="tl-chips">${groups[g].map(chip).join('') || '<span class="tl-none">—</span>'}</div>
    </div>`
  ).join('')}</div>`;
}

function civChip(r, metric) {
  const sel = TL.sel === r.civ.id;
  return `<button class="tl-chip ${sel ? 'sel' : ''} ${r.few ? 'few' : ''}" data-sel="${r.civ.id}" title="${esc(r.civ.name)}${r.few ? ' · pochi dati' : ''}">
    ${flagImg(r.civ)}<span class="tl-name">${esc(r.civ.name)}</span><span class="tl-metric">${metric}</span>
  </button>`;
}

function sourceLine(data, what) {
  const key = tlKey();
  if (TL.loading[key] && !data?.fetchedAt) {
    const slow = { ages: ' Leggo le pagine delle 25 civiltà una alla volta: serve circa mezzo minuto.', history: ' Scarico le ultime 6 patch una alla volta.' }[tlSettings().tab] || '';
    return `<span class="mx-src">Caricamento…</span> Scarico ${what} da AoE4 World.${slow}`;
  }
  if (data?.fetchedAt) {
    return `<span class="mx-src data">AoE4 World</span> ${what} · aggiornati ${ago(data.fetchedAt)}${TL.loading[key] ? ' · aggiorno…' : ''}
      ${data.error ? '<div class="mx-src-err">Ultimo aggiornamento non riuscito: uso la copia salvata.</div>' : ''}`;
  }
  return `<span class="mx-src err">Dati non disponibili</span> ${esc(data?.error || '')}`;
}

// Modalità + Lega. `only1v1`: la lista esiste solo in 1v1 (Età): i filtri si vedono ma sono bloccati.
function filterBar({ only1v1 = false } = {}) {
  const t = tlSettings();
  const mode = only1v1 ? 'rm_solo' : t.mode;
  return `<div class="tl-filter ${only1v1 ? 'locked' : ''}" ${only1v1 ? 'title="AoE4 World pubblica il win rate per durata della partita solo per il 1v1, senza filtro per lega"' : ''}>
      <span class="tl-flabel">Modalità</span>
      <div class="mx-seg tl-seg">${TL_MODES.map(([v, l]) => `<button data-mode="${v}" class="${v === mode ? 'on' : ''}" ${only1v1 ? 'disabled' : ''}>${l}</button>`).join('')}</div>
    </div>
    <label class="inline tl-filter ${only1v1 ? 'locked' : ''}">Lega
      <select id="tlRank" ${only1v1 ? 'disabled' : ''}>${RANK_LEVELS.map(([v, l]) => `<option value="${esc(v)}" ${!only1v1 && v === t.rankLevel ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
    </label>`;
}

const gradeBadge = (g) => `<span class="tl-badge g${g}">${g}</span>`;

// ---------------------------------------------------------------------
// Le cinque liste: ognuna restituisce { tools, source, body, detail }
// ---------------------------------------------------------------------

function viewCivs() {
  const t = tlSettings();
  const data = TL.data[tlKey()];
  const rows = Tiers.civTier(data, Matchups.CIVS);
  const team = t.mode !== 'rm_solo';
  return {
    filters: filterBar(),
    tools: '',
    source: sourceLine(data, `win rate classificato ${modeLong(t.mode)}, ${leagueName(t.rankLevel)}, patch attuali`),
    body: rows.length ? board(rows, (r) => civChip(r, pct(r.wr))) : '',
    detail: () => {
      const r = rows.find((x) => x.civ.id === TL.sel);
      if (!r) return null;
      return team
        ? civDetail(r, { note: `Partite classificate ${modeLong(t.mode)}: il win rate è quello delle squadre in cui gioca la civiltà. I counter civiltà contro civiltà esistono solo per il 1v1.` })
        : civDetail(r, { counters: true });
    },
    rows,
  };
}

function viewAges() {
  const t = tlSettings();
  const data = TL.data[tlKey()];
  const all = Tiers.ageTier(data, Matchups.CIVS);
  const age = Tiers.AGES.find((a) => a.key === t.age) || Tiers.AGES[0];
  const rows = all[age.key] || [];
  return {
    filters: filterBar({ only1v1: true }),
    tools: `<div class="mx-seg tl-seg">${Tiers.AGES.map((a) => `<button data-age="${a.key}" class="${a.key === age.key ? 'on' : ''}" title="${esc(a.hint)}">${a.label}</button>`).join('')}</div>`,
    source: sourceLine(data, `win rate 1v1 per durata della partita (${age.hint})${data?.failed?.length ? ` · ${data.failed.length} civiltà non lette` : ''}`),
    body: rows.length ? board(rows, (r) => civChip(r, pct(r.wr))) : '',
    detail: () => {
      const civ = Matchups.byId[TL.sel];
      if (!civ) return null;
      const per = Tiers.AGES.map((a) => ({ a, r: (all[a.key] || []).find((x) => x.civ.id === civ.id) })).filter((x) => x.r);
      if (!per.length) return null;
      const cur = per.find((x) => x.a.key === age.key)?.r || per[0].r;
      return `${detailHead(civ, cur.grade, `${age.label}: ${pct(cur.wr)}`)}
        <div class="tl-ages">${per
          .map(
            ({ a, r }) => `<div class="tl-age ${a.key === age.key ? 'on' : ''}">
              <div class="tl-age-top"><b>${a.label}</b>${gradeBadge(r.grade)}</div>
              <div class="tl-age-wr">${pct(r.wr)}</div>
              <div class="mx-wr-bar g${r.grade}"><i style="width:${r.wr.toFixed(1)}%"></i><span class="mid"></span></div>
              <div class="muted tl-small">${esc(a.hint)} · ${fmtInt(r.games)} partite${r.few ? ' · pochi dati' : ''}</div>
            </div>`
          )
          .join('')}</div>
        <p class="muted tl-small">Le età sono approssimate dalla durata della partita: chi vince le partite brevi è forte in feudale, chi vince quelle lunghe in imperiale.</p>
        ${galaxyButton(civ)}`;
    },
    rows,
  };
}

function sparkline(series) {
  const pts = series.map((s, i) => (s ? [i, s.wr] : null)).filter(Boolean);
  if (!pts.length) return '';
  const W = 260;
  const H = 80;
  const lo = Math.min(44, ...pts.map((p) => p[1])) - 1;
  const hi = Math.max(56, ...pts.map((p) => p[1])) + 1;
  const x = (i) => (series.length === 1 ? W / 2 : 8 + (i / (series.length - 1)) * (W - 16));
  const y = (v) => H - 8 - ((v - lo) / (hi - lo)) * (H - 16);
  return `<svg class="tl-spark" viewBox="0 0 ${W} ${H}">
    <line class="tl-spark-mid" x1="0" x2="${W}" y1="${y(50).toFixed(1)}" y2="${y(50).toFixed(1)}"/>
    <polyline points="${pts.map(([i, v]) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}"/>
    ${pts.map(([i, v]) => `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="3.2"><title>${pct(v)}</title></circle>`).join('')}
  </svg>`;
}

function trend(delta) {
  if (delta === null || delta === undefined) return '<span class="tl-trend new">nuova</span>';
  if (Math.abs(delta) < 0.5) return '<span class="tl-trend flat">=</span>';
  return `<span class="tl-trend ${delta > 0 ? 'up' : 'down'}">${delta > 0 ? '▲' : '▼'} ${Math.abs(delta).toFixed(1).replace('.', ',')}</span>`;
}

function viewHistory() {
  const t = tlSettings();
  const data = TL.data[tlKey()];
  const h = Tiers.historyTier(data, Matchups.CIVS);
  const span = h.patches.length ? `patch ${h.patches[0].short} → ${h.patches[h.patches.length - 1].short}` : 'ultime patch';
  const movers = [...h.rows].filter((r) => r.delta !== null).sort((a, b) => b.delta - a.delta);
  return {
    filters: filterBar(),
    tools: movers.length
      ? `<div class="tl-movers"><span>In salita:</span>${movers.slice(0, 3).map((r) => `<button class="tl-mini" data-sel="${r.civ.id}">${flagImg(r.civ)}${trend(r.delta)}</button>`).join('')}
         <span>In calo:</span>${movers.slice(-3).reverse().map((r) => `<button class="tl-mini" data-sel="${r.civ.id}">${flagImg(r.civ)}${trend(r.delta)}</button>`).join('')}</div>`
      : '',
    source: sourceLine(data, `win rate classificato ${modeLong(t.mode)}, ${leagueName(t.rankLevel)}, ${span}`),
    body: h.rows.length ? board(h.rows, (r) => civChip(r, `${pct(r.wr)} ${trend(r.delta)}`)) : '',
    detail: () => {
      const r = h.rows.find((x) => x.civ.id === TL.sel);
      if (!r) return null;
      return `${detailHead(r.civ, r.grade, `Patch attuale: ${pct(r.wr)}`)}
        <div class="tl-spark-box">${sparkline(r.series)}
          <div class="tl-spark-x">${h.patches.map((p) => `<span>${esc(p.short)}</span>`).join('')}</div></div>
        <table class="tl-table"><tr><th>Patch</th><th>Data</th><th>Win rate</th><th>Partite</th></tr>
          ${h.patches
            .map((p, i) => {
              const s = r.series[i];
              return `<tr><td>${esc(p.short)}</td><td class="muted">${esc(p.date)}</td><td>${s ? pct(s.wr) : '—'}</td><td class="muted">${s ? fmtInt(s.games) : 'non disponibile'}</td></tr>`;
            })
            .reverse()
            .join('')}</table>
        ${galaxyButton(r.civ)}`;
    },
    rows: h.rows,
  };
}

function viewUnits() {
  const data = TL.data[tlKey()];
  const { graded, support } = Tiers.unitTier(data, Matchups.CIVS);
  const chip = (u) => `<button class="tl-chip unit ${TL.sel === 'u:' + u.id ? 'sel' : ''}" data-sel="u:${esc(u.id)}" title="${esc(u.name)} · ${esc(u.civs.map((c) => c.name).join(', '))}">
      <span class="tl-flags">${u.civs.slice(0, 3).map((c) => flagImg(c)).join('')}</span>
      <span class="tl-name">${esc(u.name)}</span><span class="tl-metric">${u.ratio.toFixed(2).replace('.', ',')}×</span>
    </button>`;
  return {
    filters: '<span class="muted tl-small">Le statistiche delle unità non dipendono da modalità e lega.</span>',
    tools: '',
    source: sourceLine(data, 'statistiche delle unità (data.aoe4world.com)'),
    body: graded.length
      ? board(graded, chip) +
        `<details class="tl-support"><summary>Unità uniche di supporto o economiche (${support.length}): senza grado di combattimento</summary>
          <div class="tl-chips">${support.map((u) => `<button class="tl-chip unit ${TL.sel === 'u:' + u.id ? 'sel' : ''}" data-sel="u:${esc(u.id)}"><span class="tl-flags">${u.civs.slice(0, 3).map((c) => flagImg(c)).join('')}</span><span class="tl-name">${esc(u.name)}</span></button>`).join('')}</div>
        </details>`
      : '',
    detail: () => {
      const id = String(TL.sel || '').replace(/^u:/, '');
      const u = graded.find((x) => x.id === id) || support.find((x) => x.id === id);
      return u ? unitDetail(u) : null;
    },
    rows: graded,
  };
}

// ---------------------------------------------------------------------
// Pannelli di dettaglio
// ---------------------------------------------------------------------

function detailHead(civ, grade, sub) {
  return `<div class="tl-dhead">
    ${flagImg(civ, 'lg')}
    <div class="grow"><h2 class="mx-name">${esc(civ.name)}</h2><div class="muted">${sub}</div></div>
    ${gradeBadge(grade)}
  </div>`;
}

function galaxyButton(civ) {
  return `<button class="btn sm tl-galaxy" data-galaxy="${civ.id}">✦ Apri in Matchup Galaxy</button>`;
}

function civRows(list, empty) {
  if (!list.length) return `<p class="muted tl-small">${empty}</p>`;
  return list
    .map(
      (x) => `<button class="tl-crow" data-sel="${x.civ.id}">${flagImg(x.civ)}<span class="grow">${esc(x.civ.name)}</span>
        <b class="${x.wr >= 50 ? 'pos' : 'neg'}">${pct(x.wr)}</b><span class="muted">${fmtInt(x.games)}</span></button>`
    )
    .join('');
}

function civDetail(r, { counters = false, note = '' } = {}) {
  let ctr = '';
  if (counters) {
    const mu = TL.data[`mu:${tlSettings().rankLevel}`];
    if (mu?.pairs) {
      const c = Tiers.counters(r.civ, mu, Matchups.CIVS);
      ctr = `<div class="mx-sec avoid"><h3><span>✕</span>Attenzione a (counter)</h3>${civRows(c.weakVs, 'Nessun dato')}</div>
        <div class="mx-sec do"><h3><span>▶</span>Forte contro</h3>${civRows(c.strongVs, 'Nessun dato')}</div>
        <p class="muted tl-small">Win rate di ${esc(r.civ.name)} contro ciascuna civiltà, ranked 1v1.</p>`;
    } else if (mu?.error) {
      ctr = `<p class="muted tl-small">Counter non disponibili: ${esc(mu.error)}</p>`;
    }
  }
  return `${detailHead(r.civ, r.grade, GRADE_HINT[r.grade])}
    <div class="mx-stats">
      <div class="mx-wr"><div class="mx-wr-num g${r.grade}">${pct(r.wr)}</div>
        <div class="mx-wr-lbl">delle partite vinte<br><span class="muted">${fmtInt(r.games)} partite${r.few ? ' · <b class="mx-few">pochi dati</b>' : ''}</span></div></div>
      <div class="mx-wr-bar g${r.grade}"><i style="width:${r.wr.toFixed(1)}%"></i><span class="mid"></span></div>
      <div class="mx-stats-foot"><span>Scelta nel <b>${pct(r.pick)}</b> delle partite</span><span>Durata tipica <b>${fmtMin(r.duration)}</b></span></div>
    </div>
    ${note ? `<p class="muted tl-small">${esc(note)}</p>` : ''}
    ${ctr}
    ${galaxyButton(r.civ)}`;
}

const AGE_NAME = { 1: 'Età buia', 2: 'Feudale', 3: 'Castelli', 4: 'Imperiale' };

function unitDetail(u) {
  const s = u.stats;
  const li = (a) => a.map((x) => `<li>${esc(x)}</li>`).join('');
  return `<div class="tl-dhead">
      <span class="tl-flags lg">${u.civs.map((c) => flagImg(c, 'lg')).join('')}</span>
      <div class="grow"><h2 class="mx-name">${esc(u.name)}</h2>
        <div class="muted">${esc(u.civs.map((c) => c.name).join(' · '))}</div></div>
      ${u.grade ? gradeBadge(u.grade) : '<span class="mx-tag">Supporto</span>'}
    </div>
    ${
      u.grade
        ? `<div class="mx-stats">
        <div class="mx-wr"><div class="mx-wr-num g${u.grade}">${u.ratio.toFixed(2).replace('.', ',')}×</div>
          <div class="mx-wr-lbl">efficienza rispetto alle unità standard<br><span class="muted">${esc(u.display[0] || u.groupLabel)} · ${esc(u.groupLabel)}</span></div></div>
        <div class="tl-ustats">
          <span>Età <b>${AGE_NAME[u.minAge] || u.minAge}</b></span>
          <span>Costo <b>${fmtInt(Math.round(s.cost))}</b></span>
          <span>Vita <b>${fmtInt(Math.round(s.hp))}</b></span>
          <span>Danno/s <b>${s.dps.toFixed(1).replace('.', ',')}</b></span>
          ${s.range > 1 ? `<span>Gittata <b>${s.range.toFixed(1).replace('.', ',')}</b></span>` : ''}
        </div>
        <div class="muted tl-small">Valori della variante dell'età ${AGE_NAME[s.age] || s.age}.</div>
      </div>`
        : `<div class="mx-stats none">Unità di supporto o economica: non ha un grado di combattimento.</div>`
    }
    ${u.summary ? `<p class="tl-desc">${esc(u.summary)}</p>` : ''}
    ${u.plus.length ? `<div class="mx-sec do"><h3><span>+</span>Punti di forza</h3><ul>${li(u.plus)}</ul></div>` : ''}
    ${u.minus.length ? `<div class="mx-sec avoid"><h3><span>−</span>Punti deboli</h3><ul>${li(u.minus)}</ul></div>` : ''}
    ${
      u.counteredBy.length
        ? `<div class="mx-sec counters"><h3><span>⚔</span>Counter</h3><div class="tl-tags">${u.counteredBy.map((c) => `<span class="mx-tag">${esc(c)}</span>`).join('')}</div></div>`
        : ''
    }
    <p class="muted tl-small">Descrizioni e counter da AoE4 World (in inglese). Il grado confronta √(vita × danno al secondo) ÷ costo con le unità standard della stessa classe ed età: non considera bonus contro classi, armature, abilità o danno ad area.</p>`;
}

// ---------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------

const VIEWS = { civs: viewCivs, units: viewUnits, ages: viewAges, history: viewHistory };

function tlRender() {
  if (!S.settings) return;
  const t = tlSettings();
  const tab = TL_TABS.find(([k]) => k === t.tab) || TL_TABS[0];
  $('tlTabs').innerHTML = TL_TABS.map(([k, l]) => `<button data-tab="${k}" class="${k === t.tab ? 'on' : ''}">${l}</button>`).join('');
  $('tlIntro').textContent = tab[2];

  const v = VIEWS[t.tab]();
  const key = tlKey();
  $('tlFilters').innerHTML = v.filters || '';
  $('tlTools').innerHTML = v.tools;
  $('tlSource').innerHTML = `<div class="grow">${v.source}</div>
    <button class="btn sm" id="tlRefresh" ${TL.loading[key] ? 'disabled' : ''} title="Riscarica i dati da AoE4 World (al massimo ogni 10 minuti)">↻ Aggiorna</button>`;
  $('tlBoard').innerHTML =
    v.body ||
    (TL.loading[key] ? '<div class="tl-empty"><div class="tl-spinner"></div>Caricamento dei dati…</div>' : '<div class="tl-empty">Nessun dato da mostrare.</div>');

  const d = v.detail();
  $('tlDetail').innerHTML =
    d ||
    `<div class="mx-empty"><div class="mx-empty-ico">✦</div><h3>${esc(tab[1])}</h3>
      <p class="muted">Clicca su ${t.tab === 'units' ? 'un’unità' : 'una civiltà'} per vedere grado${t.tab === 'civs' ? ', counter' : ''} e dettagli.</p>
      <div class="tl-legend">${Tiers.GRADES.map((g) => `<div>${gradeBadge(g)} ${GRADE_HINT[g]}</div>`).join('')}</div>
      <p class="muted tl-small">${
        t.tab === 'units'
          ? 'Grado dall’efficienza rispetto alle unità standard: S ≥1,35× · A ≥1,12× · B ≥0,92× · C ≥0,75× · D sotto.'
          : 'Grado dal win rate: S ≥53% · A ≥51% · B ≥49% · C ≥47% · D sotto. Con poche partite il valore è avvicinato al 50%.'
      }</p></div>`;
}

// Eventi delegati: la pagina si ridisegna spesso, gli ascoltatori restano sul contenitore
$('tab-tiers').addEventListener('click', (e) => {
  const t = tlSettings();
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.tab && b.closest('#tlTabs')) {
    t.tab = b.dataset.tab;
    TL.sel = null;
    saveSettings();
    tlRender();
    if (!TL.data[tlKey()]) tlLoad();
  } else if (b.id === 'tlRefresh') {
    tlLoad(true);
  } else if (b.dataset.mode) {
    t.mode = b.dataset.mode; // la civiltà selezionata resta: esiste in ogni modalità
    saveSettings();
    tlRender();
    if (!TL.data[tlKey()]) tlLoad();
  } else if (b.dataset.age) {
    t.age = b.dataset.age;
    saveSettings();
    tlRender();
  } else if (b.dataset.galaxy) {
    mxSettings().civ = b.dataset.galaxy;
    saveSettings();
    document.querySelector('.nav button[data-tab="matchup"]').click();
  } else if (b.dataset.sel) {
    TL.sel = TL.sel === b.dataset.sel ? null : b.dataset.sel;
    tlRender();
  }
});

$('tab-tiers').addEventListener('change', (e) => {
  if (e.target.id !== 'tlRank') return;
  tlSettings().rankLevel = e.target.value;
  saveSettings();
  tlRender();
  if (!TL.data[tlKey()]) tlLoad();
});

document.querySelector('.nav button[data-tab="tiers"]').addEventListener('click', () => {
  tlRender();
  tlLoad(); // il processo principale risponde dalla cache se i dati hanno meno di 24 ore
});
