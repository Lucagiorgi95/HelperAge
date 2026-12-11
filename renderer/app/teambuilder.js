// Team Builder: quali civiltà si abbinano meglio in squadra (2v2, 3v3, 4v4): indice dai dati (forza, duo, mappa), ruolo stimato a parte.
// Dati di AoE4 World: win rate delle coppie (2v2 classificato), win rate delle civiltà nella modalità e su
// ogni mappa, win rate per durata della partita (ruoli). Il calcolo è in teams.js.
// Con una mappa scelta la forza delle civiltà è quella su quella mappa; sinergia e ruoli restano generali
// (AoE4 World non pubblica le coppie per mappa). Accanto si vede sempre il risultato in generale.
// Usa le globali di app.js (S, $, esc, api, saveSettings), extras.js (cleanErr), matchups.js (Matchups),
// galaxy.js (pct, fmtInt, ago, myCiv), tierlist.js (flagImg, gradeBadge) e tiers.js (Tiers).

const TB = { data: {}, loading: {}, models: {}, best: {} };

// Partite "virtuali" con cui la forza su una mappa viene avvicinata alla forza generale della civiltà:
// con poche partite sulla mappa conta soprattutto il dato generale
const MAP_PRIOR = 150;

function tbSettings() {
  S.settings.teams ||= {};
  const t = S.settings.teams;
  t.format ??= 'rm_2v2';
  if (!Teams.FORMATS[t.format]) t.format = 'rm_2v2';
  t.slots ||= {};
  for (const [f, def] of Object.entries(Teams.FORMATS)) {
    const n = def.roles.length;
    if (!Array.isArray(t.slots[f]) || t.slots[f].length !== n) t.slots[f] = Array(n).fill(null);
  }
  t.map ||= {}; // mappa scelta per formato: id della mappa, 0 = tutte
  // posizioni riempite in automatico (Completa / Usa): il confronto mappa-generale parte solo dalle scelte fatte a mano
  t.auto ||= {};
  for (const [f, def] of Object.entries(Teams.FORMATS)) {
    if (!Array.isArray(t.auto[f]) || t.auto[f].length !== def.roles.length) t.auto[f] = Array(def.roles.length).fill(false);
  }
  t.focus ??= 1;
  t.duoCiv ??= ''; // migliori duo filtrati per questa civiltà ('' = tutte)
  delete t.onlyMine; // sostituito dal filtro per civiltà
  return t;
}

const tbSlots = () => {
  const t = tbSettings();
  return Teams.FORMATS[t.format].roles.map((role, i) => ({ civ: t.slots[t.format][i], role }));
};
const mapId = () => tbSettings().map[tbSettings().format] || 0;

// ---------------------------------------------------------------------
// Caricamento
// ---------------------------------------------------------------------

async function fetchInto(jobs, force) {
  const pending = Object.entries(jobs).filter(([k]) => force || (!TB.data[k] && !TB.loading[k]));
  if (!pending.length) return false;
  pending.forEach(([k]) => (TB.loading[k] = true));
  tbRender();
  await Promise.all(
    pending.map(async ([k, req]) => {
      TB.data[k] = await api.invoke('tier:data', { ...req, force }).catch((e) => ({ error: cleanErr(e) }));
      TB.loading[k] = false;
    })
  );
  TB.models = {};
  TB.best = {};
  return true;
}

// coppie 2v2, civiltà 2v2 (base della sinergia), civiltà del formato, mappe del formato, mappa scelta, durate
async function tbLoad(force = false) {
  const { format } = tbSettings();
  const id = mapId();
  const jobs = {
    duos: { kind: 'teams' },
    civ2v2: { kind: 'civs', mode: 'rm_2v2' },
    // per il 2v2 i win rate del formato sono quelli di civ2v2: niente richiesta doppia
    ...(format !== 'rm_2v2' && { [`civ:${format}`]: { kind: 'civs', mode: format } }),
    [`maps:${format}`]: { kind: 'maps', mode: format },
  };
  if (id) jobs[`mapciv:${format}:${id}`] = { kind: 'mapCivs', mode: format, mapId: id };
  if (await fetchInto(jobs, force)) tbRender();
  // le durate richiedono le pagine delle 25 civiltà: arrivano dopo, i ruoli compaiono quando ci sono
  if (await fetchInto({ ages: { kind: 'ages' } }, force)) tbRender();
}

// ---------------------------------------------------------------------
// Modelli: generale e per la mappa scelta
// ---------------------------------------------------------------------

// Forza su una mappa: vittorie e partite sulla mappa + MAP_PRIOR partite al ritmo generale della civiltà
function blendMap(mapStats, general) {
  const civs = {};
  for (const [api, g] of Object.entries(general?.civs || {})) {
    const pg = g.games ? g.wins / g.games : 0.5;
    const m = mapStats?.civs?.[api] || { wins: 0, games: 0 };
    civs[api] = { wins: m.wins + MAP_PRIOR * pg, games: m.games + MAP_PRIOR, mapGames: m.games };
  }
  return { civs };
}

function tbModels() {
  const { format } = tbSettings();
  if (!TB.data.duos?.pairs || !TB.data.civ2v2?.civs) return { general: null, map: null };
  const fmt = TB.data[`civ:${format}`]?.civs ? TB.data[`civ:${format}`] : TB.data.civ2v2; // senza dati del formato: 2v2
  const base = { duos: TB.data.duos, civ2v2: TB.data.civ2v2, ages: TB.data.ages };
  const gk = `g:${format}`;
  TB.models[gk] ||= Teams.model(Matchups.CIVS, { ...base, civFmt: fmt });
  const id = mapId();
  const md = id && TB.data[`mapciv:${format}:${id}`];
  let map = null;
  if (md?.civs) {
    const mk = `m:${format}:${id}`;
    TB.models[mk] ||= Teams.model(Matchups.CIVS, { ...base, civFmt: blendMap(md, fmt) });
    map = TB.models[mk];
  }
  return { general: TB.models[gk], map };
}
// modello usato per griglia, suggerimenti e completamento: quello della mappa se scelta, altrimenti generale
const activeModel = () => {
  const { general, map } = tbModels();
  return map || (mapId() ? null : general);
};

// Elenco delle mappe per i filtri: prima il pool attuale (per frequenza), poi le altre più giocate
function mapChoices() {
  const d = TB.data[`maps:${tbSettings().format}`];
  if (!d?.maps) return [];
  const byId = new Map(d.maps.map((m) => [m.id, m]));
  const pool = (d.pool || []).map((p) => ({ id: p.id, name: p.name, games: byId.get(p.id)?.games || 0, pool: true }));
  const ids = new Set(pool.map((p) => p.id));
  const rest = d.maps.filter((m) => !ids.has(m.id)).sort((a, b) => b.games - a.games).slice(0, Math.max(0, 10 - pool.length));
  return [...pool, ...rest.map((m) => ({ id: m.id, name: m.name, games: m.games, pool: false }))];
}
const mapName = (id) => mapChoices().find((m) => m.id === id)?.name || TB.data[`mapciv:${tbSettings().format}:${id}`]?.map || 'mappa';

// ---------------------------------------------------------------------
// Pezzi di interfaccia
// ---------------------------------------------------------------------

const sgn = (v, d = 1) => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v).toFixed(d).replace('.', ',');
const tone = (v, t = 0.6) => (v > t ? 'pos' : v < -t ? 'neg' : 'neu');
const civOf = (id) => Matchups.byId[id];
const idx = (v) => v.toFixed(1).replace('.', ',');

// Spiegazione dei ruoli, con lo schema delle posizioni del formato
// Legenda breve dei ruoli (la spiegazione completa è nel suggerimento al passaggio del mouse)
const ROLE_SHORT = {
  flank: 'esterno, il primo a essere attaccato: serve forza a inizio partita',
  pocket: 'centrale e protetto: serve forza nella partita lunga',
};
function rolesLegend() {
  return `<div class="tb-legend">${['flank', 'pocket']
    .map((r) => `<span class="tb-leg" title="${esc(`${Teams.ROLES[r].label} · ${Teams.ROLES[r].where}. ${Teams.ROLES[r].hint}`)}"><b class="tb-pr ${r}">${Teams.ROLES[r].label}</b> ${ROLE_SHORT[r]}</span>`)
    .join('')}</div>`;
}

// Posizione della squadra: tutta la scheda si clicca per selezionarla (la civiltà si sceglie dalla griglia sotto)
function slotCard(slot, i, m, focus) {
  const civ = slot.civ ? civOf(slot.civ) : null;
  const role = Teams.ROLES[slot.role];
  const fit = civ && m ? m.roleFit(civ.id, slot.role) : null;
  return `<div class="tb-slot ${slot.role} ${focus ? 'focus' : ''} ${civ ? '' : 'is-empty'}">
    <button class="tb-slotbtn" data-focus="${i}" aria-pressed="${focus}" title="${esc(`Posizione ${i + 1}: ${role.label} (${role.where}) — ${role.hint}`)}">
      <span class="tb-role">${role.label}<em>${role.where}</em></span>
      ${civ ? flagImg(civ, 'tb-flag') : '<span class="tb-flag tb-free">+</span>'}
      <span class="tb-slotname">${civ ? esc(civ.name) : focus ? 'Scegli sotto' : 'Libera'}</span>
      ${
        fit !== null && TB.data.ages?.civs
          ? `<span class="tb-fit ${tone(fit, 1)}" title="Quanto rende questa civiltà nella fase di gioco del ruolo, rispetto alla sua media">adatta al ruolo ${sgn(fit)}</span>`
          : '<span class="tb-fit neu">&nbsp;</span>'
      }
    </button>
    ${civ ? `<button class="tb-clearslot" data-clearslot="${i}" title="Libera la posizione" aria-label="Libera la posizione ${i + 1}">✕</button>` : ''}
  </div>`;
}

// Griglia di scelta: tutte le civiltà, con l'indice di squadra che si otterrebbe nella posizione selezionata
function pickerHtml(m) {
  const t = tbSettings();
  const slots = tbSlots();
  const i = Math.min(t.focus, slots.length - 1);
  const role = Teams.ROLES[slots[i].role];
  const scores = m ? new Map(m.suggest(slots, i, Matchups.CIVS.length).map((x, n) => [x.civ.id, { ...x, rank: n }])) : new Map();
  const n = Matchups.CIVS.length;
  const tiles = [...Matchups.CIVS]
    .sort((a, b) => a.name.localeCompare(b.name, 'it'))
    .map((c) => {
      const sc = scores.get(c.id);
      // fascia di colore dalla posizione in classifica: primi 20% verdi … ultimi 20% rossi
      const band = sc ? Math.min(4, Math.floor((sc.rank / n) * 5)) : 2;
      const inTeam = slots.some((s, j) => j !== i && s.civ === c.id);
      const here = slots[i].civ === c.id;
      return `<button class="tb-tile b${band} ${here ? 'here' : ''}" data-pick="${c.id}" aria-pressed="${here}"
          title="${esc(`${c.name}${sc ? ` · indice di squadra ${sc.team.index.toFixed(1)} (${sc.rank + 1}ª su ${n})` : ''}${inTeam ? ' · già in squadra' : ''}`)}">
        ${flagImg(c)}
        <span class="tb-tname">${esc(c.name)}</span>
        ${sc ? `<span class="tb-tscore">${idx(sc.team.index)}</span>` : ''}
        ${inTeam ? '<span class="tb-tdup" title="Già in squadra">2×</span>' : ''}
      </button>`;
    })
    .join('');
  const where = mapId() ? ` · ${esc(mapName(mapId()))}` : '';
  return `<section class="cm-card tb-pick">
    <h3 class="cm-h">Scegli per la posizione ${i + 1} <span class="tb-pr ${slots[i].role}">${role.label}</span><span class="muted tl-small">${where}</span></h3>
    <p class="muted tl-small tb-pick-hint">Il numero è l’indice di squadra che otterresti con quella civiltà: verde le migliori, rosso le peggiori.</p>
    ${m ? `<div class="tb-tiles">${tiles}</div>` : '<div class="tl-empty mp-small-empty"><div class="tl-spinner"></div>Carico i dati…</div>'}
  </section>`;
}

function meter(label, value, hint, scale = 6) {
  const w = Math.min(50, (Math.abs(value) / scale) * 50);
  return `<div class="tb-meter" title="${esc(hint)}">
    <span class="tb-ml">${label}</span>
    <div class="tb-mbar"><i class="${value >= 0 ? 'pos' : 'neg'}" style="${value >= 0 ? `left:50%;width:${w}%` : `right:50%;width:${w}%`}"></i><b></b></div>
    <span class="tb-mv ${tone(value)}">${sgn(value)}</span>
  </div>`;
}

function scoreHtml(m, general) {
  const t = tbSettings();
  const slots = tbSlots();
  const team = m ? m.team(slots) : null;
  if (!team)
    return `<div class="tb-score is-empty"><div class="tb-score-empty">L’indice di squadra compare qui<br><span class="muted tl-small">Scegli almeno una civiltà, oppure premi “Completa la squadra”.</span></div></div>`;
  const grade = Tiers.gradeWr(team.index);
  const id = mapId();
  const gen = id && general ? general.team(slots) : null;
  const fmtLabel = Teams.FORMATS[t.format].label;
  return `<div class="tb-score g${grade}">
      <div class="tb-score-top">
        <div class="tb-index"><span>${id ? `Indice su ${esc(mapName(id))}` : 'Indice di squadra'}</span><b>${idx(team.index)}</b>
          ${gen ? `<em title="Lo stesso indice senza considerare la mappa">in generale ${idx(gen.index)} <span class="${tone(team.index - gen.index, 0.2)}">(${sgn(team.index - gen.index)})</span></em>` : ''}</div>
        ${gradeBadge(grade)}
      </div>
      <div class="tb-meters">
        ${meter(id ? 'Forza qui' : 'Forza', team.strength - 50, id ? `Win rate medio delle civiltà su ${mapName(id)} nel ${fmtLabel} classificato, rispetto al 50%` : `Win rate medio delle civiltà nel ${fmtLabel} classificato, rispetto al 50%`)}
        ${meter('Sinergia', team.synergy, 'Quanto le coppie della squadra vincono insieme più del previsto (dati 2v2, tutte le mappe)')}
      </div>
      <div class="tb-meters tb-est">
        ${meter('Ruoli · stima', team.role, 'Stima, non entra nell’indice: quanto ogni civiltà rende nelle partite 1v1 brevi (fianco) o lunghe (tasca) rispetto alla sua media. AoE4 World non pubblica dati per posizione.')}
      </div>
    ${
      team.pairs.length
        ? `<div class="tb-pairs-h">Affinità delle coppie</div><div class="tb-pairs">${team.pairs
            .map(
              (p) => `<span class="tb-pair ${tone(p.synergy)}" title="${esc(`${civOf(p.a).name} + ${civOf(p.b).name}: ${p.games ? `${pct(p.wr)} su ${fmtInt(p.games)} partite insieme (previsto ${pct(p.expected)})` : 'nessuna partita insieme nei dati'}`)}">
            ${flagImg(civOf(p.a))}${flagImg(civOf(p.b))}<b>${p.games ? sgn(p.synergy) : 'n.d.'}</b></span>`
            )
            .join('')}</div>`
        : ''
    }
    </div>`;
}

// Pannello principale: formazione a sinistra, indice di squadra a destra
function teamHtml(m, general) {
  const t = tbSettings();
  const slots = tbSlots();
  return `<section class="cm-card tb-hero">
    <div class="tb-hero-head">
      <h3 class="cm-h">La tua squadra <span class="muted tl-small">${Teams.FORMATS[t.format].label} classificato${mapId() ? ` · ${esc(mapName(mapId()))}` : ' · tutte le mappe'}</span></h3>
      ${rolesLegend()}
    </div>
    <div class="tb-hero-body">
      <div class="tb-hero-left">
        <div class="tb-lineup">${slots.map((s, i) => slotCard(s, i, m || general, i === t.focus)).join('')}</div>
        <div class="tb-actions">
          <button class="btn primary sm" id="tbComplete" ${m && slots.some((s) => !s.civ) ? '' : 'disabled'}>✦ Completa la squadra${mapId() ? ` per ${esc(mapName(mapId()))}` : ''}</button>
          <button class="btn sm ghost" id="tbClear">Svuota</button>
        </div>
      </div>
      ${scoreHtml(m, general)}
    </div>
  </section>`;
}

// Con una mappa scelta: la squadra migliore per quella mappa e quella migliore in generale, a confronto
function compareHtml(mapModel, general) {
  const id = mapId();
  if (!id || !mapModel || !general) return '';
  const t = tbSettings();
  // si parte dalle civiltà scelte a mano: quelle messe in automatico tornano libere
  const slots = tbSlots().map((s, i) => (t.auto[t.format][i] ? { ...s, civ: null } : s));
  const key = `${t.format}|${id}|${slots.map((s) => s.civ || '-').join(',')}`;
  if (!TB.best[key]) {
    const onMap = mapModel.complete(slots);
    const anywhere = general.complete(slots);
    TB.best = { [key]: { onMap, anywhere } }; // si tiene solo l'ultimo confronto
  }
  const { onMap, anywhere } = TB.best[key];
  const row = (label, team, kind) => {
    const a = mapModel.team(team);
    const g = general.team(team);
    return `<div class="tb-cmp-row">
      <div class="tb-cmp-l"><b>${label}</b></div>
      <div class="tb-cmp-team">${team
        .map((s) => `<span class="tb-cmp-civ ${s.role}" title="${esc(`${Teams.ROLES[s.role].label}: ${civOf(s.civ).name}`)}">${flagImg(civOf(s.civ))}<span>${esc(civOf(s.civ).name)}</span></span>`)
        .join('')}</div>
      <div class="tb-cmp-v"><span>su ${esc(mapName(id))} <b>${idx(a.index)}</b></span><span class="muted">in generale <b>${idx(g.index)}</b></span></div>
      <button class="btn sm" data-useteam="${kind}">Usa</button>
    </div>`;
  };
  const same = onMap.every((s, i) => s.civ === anywhere[i].civ);
  return `<section class="cm-card tb-compare">
    <h3 class="cm-h">${esc(mapName(id))} o in generale? <span class="muted tl-small">squadre migliori partendo dalle posizioni già scelte</span></h3>
    ${row(`Per ${esc(mapName(id))}`, onMap, 'map')}
    ${same ? `<p class="muted tl-small">In generale la squadra migliore è la stessa: questa composizione funziona ovunque.</p>` : row('In generale (senza mappa)', anywhere, 'general')}
    <p class="muted tl-small">Su una mappa cambia la forza delle civiltà (win rate su quella mappa); sinergia delle coppie e ruoli restano quelli generali, perché AoE4 World non li pubblica per mappa.</p>
  </section>`;
}

function suggestHtml(m) {
  const t = tbSettings();
  const slots = tbSlots();
  const i = Math.min(t.focus, slots.length - 1);
  const role = Teams.ROLES[slots[i].role];
  if (!m) return `<section class="cm-card tb-suggest"><h3 class="cm-h">Consigliate</h3><div class="tl-empty mp-small-empty"><div class="tl-spinner"></div>Caricamento…</div></section>`;
  const list = m.suggest(slots, i, 6);
  const mates = slots.filter((s, j) => j !== i && s.civ);
  return `<section class="cm-card tb-suggest">
    <h3 class="cm-h">Consigliate <span class="muted tl-small">posizione ${i + 1} · ${role.label.toLowerCase()}</span></h3>
    <p class="muted tl-small tb-pick-hint">${mates.length ? 'Ordinate per indice: forza e affinità con i compagni già scelti.' : 'Ordinate per forza della civiltà.'} “Ruolo” è una stima a parte.</p>
    ${list
      .map(
        (x, n) => `<button class="tb-sug ${x.civ.id === slots[i].civ ? 'cur' : ''}" data-pick="${x.civ.id}">
        <span class="cm-rank">${n + 1}</span>${flagImg(x.civ)}
        <span class="grow"><b>${esc(x.civ.name)}</b>${mates.some((s) => s.civ === x.civ.id) ? ' <span class="cm-fam" title="La stessa civiltà due volte nella squadra è ammessa">già in squadra</span>' : ''}
          <span class="tb-sub">${
            mates.length
              ? x.mates.map((d) => `<em class="${tone(d.synergy)}">${esc(civOf(d.a === x.civ.id ? d.b : d.a).name)} ${d.games ? sgn(d.synergy) : 'n.d.'}</em>`).join('')
              : `forza ${pct(m.strength[x.civ.id])}`
          }${TB.data.ages?.civs ? `<em class="${tone(x.fit, 1)}">ruolo ${sgn(x.fit)}</em>` : ''}</span>
        </span>
        <span class="tb-sugv"><b>${idx(x.team.index)}</b>${mates.length || slots[i].civ ? `<span class="${tone(x.delta, 0.2)}">${sgn(x.delta)}</span>` : ''}</span>
      </button>`
      )
      .join('')}
  </section>`;
}

// Filtro dei migliori duo per una civiltà qualsiasi: prima quelle già in squadra, poi le altre in ordine alfabetico
function duoFilterHtml() {
  const t = tbSettings();
  const inTeam = [...new Set(t.slots[t.format].filter(Boolean))];
  const others = [...Matchups.CIVS].filter((c) => !inTeam.includes(c.id)).sort((a, b) => a.name.localeCompare(b.name, 'it'));
  const btn = (c) => `<button class="tb-dciv ${t.duoCiv === c.id ? 'on' : ''}" data-duociv="${c.id}" aria-pressed="${t.duoCiv === c.id}" title="Solo le coppie con ${esc(c.name)}">${flagImg(c)}</button>`;
  return `<div class="tb-dfilter" role="group" aria-label="Filtra i duo per civiltà">
    <button class="filter-chip ${!t.duoCiv ? 'on' : ''}" data-duociv="" aria-pressed="${!t.duoCiv}"><span>Tutte</span></button>
    ${inTeam.length ? `<span class="tb-dgroup" title="Civiltà nella tua squadra">${inTeam.map((id) => btn(civOf(id))).join('')}</span><span class="tb-dsep"></span>` : ''}
    ${others.map(btn).join('')}
  </div>`;
}

function duosHtml(m) {
  const t = tbSettings();
  if (!m) return '';
  const sel = t.duoCiv ? civOf(t.duoCiv) : null;
  const list = m.bestDuos({ minGames: 150, withCiv: sel ? sel.id : null, k: 15 });
  return `<section class="cm-card tb-duos">
    <div class="tb-duos-head">
      <h3 class="cm-h">Migliori duo${sel ? ` con ${esc(sel.name)}` : ''} <span class="muted tl-small">2v2 classificato · tutte le mappe · almeno 150 partite insieme</span></h3>
    </div>
    ${duoFilterHtml()}
    ${list.length ? '' : `<p class="muted tl-small">Nessuna coppia con almeno 150 partite insieme.</p>`}
    <table class="tl-table tb-table">
      <tr><th></th><th>Coppia</th><th>Sinergia</th><th>Win rate insieme</th><th>Previsto</th><th>Partite</th><th></th></tr>
      ${list
        .map(
          (d, n) => `<tr>
          <td class="muted">${n + 1}</td>
          <td><span class="tb-duo">${flagImg(civOf(d.a))}${flagImg(civOf(d.b))}<span>${esc(civOf(d.a).name)} + ${esc(civOf(d.b).name)}</span></span></td>
          <td class="${tone(d.synergy)}"><b>${sgn(d.synergy)}</b></td>
          <td>${pct(d.wr)}</td><td class="muted">${pct(d.expected)}</td><td class="muted">${fmtInt(d.games)}</td>
          <td><button class="btn sm ghost" data-useduo="${d.a}|${d.b}" title="Metti questa coppia nella squadra">Usa</button></td>
        </tr>`
        )
        .join('')}
    </table>
  </section>`;
}

function tbFiltersHtml() {
  const t = tbSettings();
  const id = mapId();
  const maps = mapChoices();
  const mapsBusy = TB.loading[`maps:${t.format}`] && !maps.length;
  return `<div class="tl-filter"><span class="tl-flabel">Formato</span>
      <div class="mx-seg tl-seg">${Object.entries(Teams.FORMATS).map(([k, f]) => `<button data-format="${k}" class="${k === t.format ? 'on' : ''}" aria-pressed="${k === t.format}">${f.label}</button>`).join('')}</div></div>
    <div class="tb-mapbar">
      <span class="tl-flabel">Mappa</span>
      <div class="filter-chips" role="group" aria-label="Mappa">
        <button class="filter-chip ${!id ? 'on' : ''}" data-map="0" aria-pressed="${!id}"><span>Tutte le mappe</span></button>
        ${maps.map((m) => `<button class="filter-chip ${m.id === id ? 'on' : ''} ${m.pool ? '' : 'out'}" data-map="${m.id}" aria-pressed="${m.id === id}" title="${esc(`${m.name}${m.pool ? ' · nel pool attuale' : ' · fuori dal pool'} · ${fmtInt(m.games)} partite`)}"><span>${esc(m.name)}</span></button>`).join('')}
        ${mapsBusy ? '<span class="muted tl-small">carico le mappe…</span>' : ''}
      </div>
    </div>`;
}

function tbSource() {
  const { format } = tbSettings();
  const keys = ['duos', 'civ2v2', `civ:${format}`];
  const busy = keys.some((k) => TB.loading[k]);
  const err = keys.map((k) => TB.data[k]?.error).find(Boolean);
  if (busy && !TB.data.duos?.fetchedAt) return `<span class="mx-src">Caricamento…</span> Scarico coppie e win rate da AoE4 World.`;
  if (!TB.data.duos?.pairs) return `<span class="mx-src err">Dati non disponibili</span> ${esc(err || '')}`;
  const ages = TB.loading.ages ? ' · ruoli in caricamento (pagine delle 25 civiltà)…' : TB.data.ages?.civs ? '' : ' · ruoli non disponibili';
  const id = mapId();
  const md = id ? TB.data[`mapciv:${format}:${id}`] : null;
  const label = Teams.FORMATS[format].label;
  return `<span class="mx-src data">AoE4 World</span> Coppie 2v2 classificate e win rate ${label}${id ? ` su ${esc(mapName(id))}` : ''}, patch attuali · aggiornati ${ago(TB.data.duos.fetchedAt)}${ages}
    ${format !== 'rm_2v2' ? `<div class="muted tl-small">Per il ${label} AoE4 World non pubblica statistiche di squadra: l’indice combina la forza delle civiltà nel ${label}, l’affinità di ogni coppia (dati 2v2) e i ruoli.</div>` : ''}
    ${format !== 'rm_2v2' && !TB.data[`civ:${format}`]?.civs && !TB.loading[`civ:${format}`] ? `<div class="mx-src-err">Win rate ${label} non disponibili: per la forza delle civiltà uso quelli del 2v2.</div>` : ''}
    ${id && md?.error ? `<div class="mx-src-err">Dati della mappa non disponibili: ${esc(md.error)}</div>` : ''}
    ${err ? `<div class="mx-src-err">${esc(err)}</div>` : ''}`;
}

// ---------------------------------------------------------------------
// Render ed eventi
// ---------------------------------------------------------------------

function tbRender() {
  if (!S.settings) return;
  $('tbFilters').innerHTML = tbFiltersHtml();
  $('tbSource').innerHTML = `<div class="grow">${tbSource()}</div>
    <button class="btn sm" id="tbRefresh" ${Object.values(TB.loading).some(Boolean) ? 'disabled' : ''} title="Riscarica i dati da AoE4 World (al massimo ogni 10 minuti)">↻ Aggiorna</button>`;
  const { general, map } = tbModels();
  const m = activeModel();
  // 1) squadra + indice  2) scelta della civiltà: griglia e consigliate affiancate  3) confronto mappa  4) migliori duo
  $('tbBody').innerHTML = `${teamHtml(m, general)}
    <div class="tb-choose">${pickerHtml(m)}${suggestHtml(m)}</div>
    ${compareHtml(map, general)}${duosHtml(general)}`;
}

function setSlot(i, civ, auto = false) {
  const t = tbSettings();
  t.slots[t.format][i] = civ || null;
  t.auto[t.format][i] = !!(civ && auto);
  saveSettings();
}

// Riempie la squadra con una formazione completa: le posizioni prima libere diventano "automatiche"
function fillTeam(team) {
  const t = tbSettings();
  const before = t.slots[t.format].slice();
  team.forEach((s, i) => setSlot(i, s.civ, before[i] !== s.civ || t.auto[t.format][i]));
}

$('tab-teams').addEventListener('click', (e) => {
  const t = tbSettings();
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  if (b.dataset.format) {
    t.format = b.dataset.format;
    t.focus = Math.min(t.focus, Teams.FORMATS[t.format].roles.length - 1);
    saveSettings();
    tbRender();
    tbLoad();
    return;
  }
  if (b.dataset.map !== undefined) {
    t.map[t.format] = Number(b.dataset.map) || 0;
    saveSettings();
    tbRender();
    tbLoad();
    return;
  }
  if (b.dataset.duociv !== undefined) t.duoCiv = t.duoCiv === b.dataset.duociv ? '' : b.dataset.duociv;
  else if (b.dataset.focus !== undefined) t.focus = Number(b.dataset.focus);
  else if (b.dataset.pick) {
    setSlot(t.focus, b.dataset.pick);
    // passa da solo alla prossima posizione libera (dopo quella appena scelta, poi dall'inizio)
    const slots = t.slots[t.format];
    const next = [...slots.keys()].map((k) => (t.focus + 1 + k) % slots.length).find((k) => !slots[k]);
    if (next !== undefined) t.focus = next;
  } else if (b.dataset.clearslot !== undefined) {
    const i = Number(b.dataset.clearslot);
    setSlot(i, null);
    t.focus = i;
  } else if (b.dataset.useduo) {
    const [a, c] = b.dataset.useduo.split('|');
    const roles = Teams.FORMATS[t.format].roles;
    // la coppia va nelle prime due posizioni (fianco + tasca), il resto resta com'è
    setSlot(0, a);
    setSlot(roles.indexOf('pocket'), c);
  } else if (b.dataset.useteam) {
    const best = Object.values(TB.best)[0];
    const team = best && (b.dataset.useteam === 'map' ? best.onMap : best.anywhere);
    if (team) fillTeam(team);
  } else if (b.id === 'tbComplete') {
    const m = activeModel();
    if (m) fillTeam(m.complete(tbSlots()));
  } else if (b.id === 'tbClear') t.slots[t.format].forEach((_, i) => setSlot(i, null));
  else if (b.id === 'tbRefresh') return tbLoad(true);
  else return;
  saveSettings();
  tbRender();
});

document.querySelector('.nav button[data-tab="teams"]').addEventListener('click', () => {
  const t = tbSettings();
  // al primo uso: la tua civiltà (Matchup Galaxy) in prima posizione, suggerimenti per la seconda
  if (!t._init) {
    t.slots.rm_2v2[0] = myCiv()?.id || null;
    t._init = true;
    saveSettings();
  }
  tbRender();
  tbLoad(); // dalla cache se i dati hanno meno di 24 ore
});
