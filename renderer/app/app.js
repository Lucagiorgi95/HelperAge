// `api` è una variabile globale esposta dal preload (contextBridge): non ridichiararla.
const $ = (id) => document.getElementById(id);

const S = { settings: null, builds: [], displays: [], status: {}, selectedId: null, shot: null, selRegion: 'villagers', search: '' };

const REGIONS = [
  { key: 'villagers', label: 'Numero villager', hint: 'Solo il contatore dei villager, non la popolazione', color: '#4fbf83' },
  { key: 'idle', label: 'Villager inattivi', hint: "Numero sull'icona dei villager inattivi", color: '#e0625b' },
  { key: 'pop', label: 'Popolazione', hint: 'Facoltativo: “46/50”, per l’avviso delle case', color: '#c58be0' },
  { key: 'clock', label: 'Orologio partita', hint: 'Facoltativo: timer mm:ss', color: '#5aa9e0' },
  { key: 'food', label: 'Cibo', hint: 'Facoltativo: condizioni e avvisi risorse', color: '#e8a65a' },
  { key: 'wood', label: 'Legno', hint: 'Facoltativo', color: '#b07e4c' },
  { key: 'gold', label: 'Oro', hint: 'Facoltativo', color: '#e6d35a' },
  { key: 'stone', label: 'Pietra', hint: 'Facoltativo', color: '#a9adb8' },
];

const TRIGGERS = [
  { v: 'villagers', l: '👷 Villager ≥', ph: 'n°' },
  { v: 'time', l: '⏱ Tempo ≥', ph: 'm:ss' },
  { v: 'food', l: '🍖 Cibo ≥', ph: 'qtà' },
  { v: 'wood', l: '🌲 Legno ≥', ph: 'qtà' },
  { v: 'gold', l: '💰 Oro ≥', ph: 'qtà' },
  { v: 'stone', l: '🧱 Pietra ≥', ph: 'qtà' },
  { v: 'manual', l: '✋ Manuale', ph: '—' },
];
const RES = [
  ['food', '🍖', 'Cibo'],
  ['wood', '🌲', 'Legno'],
  ['gold', '💰', 'Oro'],
  ['stone', '🧱', 'Pietra'],
  ['build', '🔨', 'Costruzione'],
];

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// dataURL → indirizzo blob: corto. Le immagini (icone delle unità, mappe) arrivano come dataURL da decine di KB:
// inserite così nell'HTML a ogni ridisegno lo appesantivano di megabyte. Il blob si crea una volta sola e il
// browser decodifica l'immagine una volta sola.
const blobUrls = new Map();
function toBlobUrl(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return dataUrl;
  let url = blobUrls.get(dataUrl);
  if (url) return url;
  try {
    const comma = dataUrl.indexOf(',');
    const type = dataUrl.slice(5, comma).split(';')[0];
    const bin = atob(dataUrl.slice(comma + 1));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    url = URL.createObjectURL(new Blob([bytes], { type }));
  } catch {
    url = dataUrl;
  }
  blobUrls.set(dataUrl, url);
  return url;
}
const blobAll = (obj) => Object.fromEntries(Object.entries(obj || {}).map(([k, v]) => [k, toBlobUrl(v)]));

// Dati già in memoria e ancora validi (meno di 24 ore, senza errore): riaprendo una scheda non si richiedono di
// nuovo al processo principale (le unità, ad esempio, sono quasi 1 MB da trasferire e rielaborare)
const isFresh = (d) => !!d?.fetchedAt && !d.error && Date.now() - d.fetchedAt < 24 * 60 * 60 * 1000;

function debounce(fn, ms) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}
const saveBuilds = debounce(() => api.invoke('builds:save', S.builds), 350);
const saveSettings = debounce(() => api.invoke('settings:save', S.settings), 350);

const getPath = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);
function setPath(obj, path, val) {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((o, k) => o[k], obj)[last] = val;
}

function fmtTime(sec) {
  if (sec === null || sec === undefined) return '--:--';
  sec = Math.floor(sec);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

// ---------- Navigazione ----------

function markActiveGroup() {
  document.querySelectorAll('.nav-group').forEach((g) => g.classList.toggle('has-active', !!g.querySelector('button[data-tab].active')));
}

document.querySelectorAll('.nav button[data-tab]').forEach((b) =>
  b.addEventListener('click', () => {
    document.querySelectorAll('.nav button[data-tab]').forEach((x) => x.classList.toggle('active', x === b));
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-' + b.dataset.tab));
    markActiveGroup();
    if (b.dataset.tab === 'calib') drawCanvas();
  })
);

// Categorie del menu: si aprono e chiudono cliccando il titolo, lo stato resta tra un avvio e l'altro.
const NAV_KEY = 'helperage.navCollapsed';
let navCollapsed = [];
try {
  navCollapsed = JSON.parse(localStorage.getItem(NAV_KEY)) || [];
} catch {}
document.querySelectorAll('.nav-group').forEach((g) => {
  const head = g.querySelector('.nav-head');
  const apply = () => {
    const closed = navCollapsed.includes(g.dataset.group);
    g.classList.toggle('collapsed', closed);
    head.setAttribute('aria-expanded', String(!closed));
  };
  apply();
  head.addEventListener('click', () => {
    const id = g.dataset.group;
    navCollapsed = navCollapsed.includes(id) ? navCollapsed.filter((x) => x !== id) : [...navCollapsed, id];
    localStorage.setItem(NAV_KEY, JSON.stringify(navCollapsed));
    apply();
  });
});
markActiveGroup();

// ---------- Stato (barra laterale) ----------

function setSt(id, cls, text) {
  const el = $(id);
  el.className = 'st ' + cls;
  el.lastElementChild.textContent = text;
}

function renderStatus() {
  const s = S.status;
  setSt(
    'stGame',
    s.gameRunning ? 'on' : '',
    !s.gameRunning ? 'Gioco non aperto' : s.gameFocused ? 'AoE4 in primo piano' : 'AoE4 aperto (in background)'
  );
  setSt('stOverlay', s.overlayVisible ? 'on' : '', s.overlayVisible ? 'Overlay visibile' : 'Overlay nascosto');
  const ocrCls = s.ocr === 'pronto' ? 'on' : s.ocr === 'errore' ? 'err' : s.ocr === 'inattivo' ? '' : 'warn';
  setSt('stOcr', ocrCls, 'Lettura: ' + s.ocr);
  const errs = [];
  if (s.ocrError) errs.push(s.ocrError);
  if (s.hotkeyErrors?.length) errs.push('Scorciatoie occupate: ' + s.hotkeyErrors.join(', '));
  $('stErr').textContent = errs.join(' · ');
  $('btnOverlay').textContent = s.overlayOn ? 'Nascondi overlay' : 'Mostra overlay';
}

function renderLive(c) {
  if (!c.active) {
    $('live').innerHTML = '<div class="live-empty">In attesa della partita…</div>';
    return;
  }
  const r = c.readings;
  const n = c.build?.steps?.length || 0;
  const k = (label, val, bad) => `<div class="kpi ${bad ? 'bad' : ''}"><b>${esc(val)}</b><span>${label}</span></div>`;
  $('live').innerHTML =
    k('Tempo', fmtTime(c.gameTime)) +
    k('Step', n ? `${c.stepIndex + 1}/${n}` : '—') +
    k('Villager', r.villagers ?? '—') +
    k('Inattivi', r.idle ?? '—', r.idle > 0);
}

$('btnNewMatch').addEventListener('click', () => api.invoke('coach:reset'));

$('btnOverlay').addEventListener('click', async () => {
  S.status = await api.invoke('overlay:toggle');
  renderStatus();
});

// ---------- Build ----------

const newBuildId = () => 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

function newStep(prev) {
  return {
    trigger: prev?.trigger && prev.trigger !== 'manual' ? prev.trigger : 'villagers',
    value: prev && prev.trigger === 'villagers' ? String(Number(prev.value || 0) + 2) : '',
    at: '',
    text: '',
    food: prev?.food ?? 0,
    wood: prev?.wood ?? 0,
    gold: prev?.gold ?? 0,
    stone: prev?.stone ?? 0,
    build: 0, // i costruttori di solito tornano a raccogliere: non si copia dallo step precedente
  };
}

const selectedBuild = () => S.builds.find((b) => b.id === S.selectedId);

function civColor(name) {
  let h = 0;
  for (const ch of name || '?') h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${h} 55% 62%)`;
}
function initials(name) {
  const w = (name || '?').trim().split(/\s+/);
  return ((w[0]?.[0] || '?') + (w[1]?.[0] || w[0]?.[1] || '')).toUpperCase();
}

function renderBuildList() {
  const q = S.search.toLowerCase();
  const list = S.builds.filter((b) => !q || (b.name + ' ' + (b.civ || '')).toLowerCase().includes(q));
  $('buildList').innerHTML =
    list
      .map(
        (b) => `<li class="bitem ${b.id === S.selectedId ? 'sel' : ''}" data-id="${b.id}">
        <div class="avatar" style="background:${civColor(b.civ || b.name)}">${esc(initials(b.civ || b.name))}</div>
        <div class="grow"><div class="t">${esc(b.name || 'Senza nome')}</div>
        <div class="s">${esc(b.civ || 'Qualsiasi civiltà')} · ${b.steps.length} step</div></div>
        ${b.id === S.settings.activeBuildId ? '<span class="badge">Attiva</span>' : ''}</li>`
      )
      .join('') || '<li class="muted" style="padding:8px">Nessuna build trovata</li>';
  $('buildList').querySelectorAll('.bitem').forEach((li) =>
    li.addEventListener('click', () => {
      S.selectedId = li.dataset.id;
      renderBuildList();
      renderEditor();
    })
  );
}

$('bSearch').addEventListener('input', (e) => {
  S.search = e.target.value;
  renderBuildList();
});

// Civiltà della build: elenco delle civiltà (i nomi importati, es. "English", si riconoscono);
// un nome che non corrisponde a nessuna civiltà resta com'è finché non se ne sceglie una
function civSelectHtml(value) {
  const c = Matchups.findCiv(value);
  const civs = [...Matchups.CIVS].sort((a, b) => a.name.localeCompare(b.name, 'it'));
  const unknown = value && !c ? `<option value="${esc(value)}" selected>${esc(value)}</option>` : '';
  return `<select data-f="civ"><option value="">Qualsiasi civiltà</option>${unknown}${civs
    .map((x) => `<option value="${esc(x.name)}" ${c?.id === x.id ? 'selected' : ''}>${esc(x.name)}</option>`)
    .join('')}</select>`;
}

function stepHtml(s, i) {
  const trig = TRIGGERS.find((t) => t.v === s.trigger) || TRIGGERS[0];
  const tot = RES.reduce((a, [k]) => a + (Number(s[k]) || 0), 0);
  return `<div class="step" data-i="${i}">
    <div class="step-num">${i + 1}</div>
    <div class="step-body">
      <div class="step-top">
        <div class="trigger">
          <select data-s="trigger">${TRIGGERS.map((t) => `<option value="${t.v}" ${t.v === s.trigger ? 'selected' : ''}>${t.l}</option>`).join('')}</select>
          <input data-s="value" value="${esc(s.value)}" placeholder="${trig.ph}" ${s.trigger === 'manual' ? 'disabled' : ''}>
        </div>
        ${
          s.trigger === 'time'
            ? ''
            : `<label class="step-at ${s.at && !BuildFormat.clock(s.at) ? 'bad' : ''}" title="Tempo previsto dalla build (m:ss), facoltativo: in partita l’overlay mostra se sei in anticipo o in ritardo, e il ripasso usa questo tempo">⏱<input data-s="at" value="${esc(s.at || '')}" placeholder="m:ss"></label>`
        }
        <div class="step-actions">
          <button class="icon-btn" data-a="up" title="Sposta su">▲</button>
          <button class="icon-btn" data-a="down" title="Sposta giù">▼</button>
          <button class="icon-btn" data-a="ins" title="Inserisci uno step sotto">＋</button>
          <button class="icon-btn danger" data-a="del" title="Elimina step">✕</button>
        </div>
      </div>
      <input class="step-text" data-s="text" value="${esc(s.text)}" placeholder="Cosa fare in questo step, es. “Mulino sulle bacche”">
      <div class="step-bottom">
        ${RES.map(([k, ico, l]) => `<label class="chip ${Number(s[k]) ? '' : 'zero'}" title="Villager su ${l}">${ico}<input type="number" min="0" data-s="${k}" value="${esc(s[k] ?? 0)}"></label>`).join('')}
        <span class="tot">${tot} villager</span>
      </div>
    </div>
  </div>`;
}

function renderEditor() {
  const b = selectedBuild();
  const ed = $('editor');
  if (!b) {
    ed.innerHTML = '<div class="empty-ed">Seleziona una build o creane una nuova.</div>';
    return;
  }
  const isActive = b.id === S.settings.activeBuildId;
  const last = b.steps[b.steps.length - 1];
  ed.innerHTML = `
    <div class="ed-head">
      <div class="ed-top">
        <input class="title-input" data-f="name" value="${esc(b.name)}" placeholder="Nome della build">
        <div class="ed-actions">
          <button id="eActivate" class="btn ${isActive ? '' : 'primary'}" ${isActive ? 'disabled' : ''}>${isActive ? '✔ In uso in partita' : 'Usa in partita'}</button>
          <button id="eReview" class="btn">🎓 Ripassa</button>
          <button id="eShare" class="btn">🔗 Condividi</button>
          <button id="eDup" class="btn">Duplica</button>
          <button id="eDelete" class="btn danger">Elimina</button>
        </div>
      </div>
      <div class="ed-meta">
        <label class="field">Civiltà${civSelectHtml(b.civ)}</label>
        <label class="field">Obiettivo villager<input data-f="villagerGoal" type="number" min="1" value="${esc(b.villagerGoal ?? 100)}"></label>
        <label class="field notes">Note<textarea data-f="notes" rows="2" placeholder="Strategia, matchup, varianti…">${esc(b.notes)}</textarea></label>
      </div>
      <div class="ed-stats">
        <span><b>${b.steps.length}</b> step</span>
        <span>Ultimo step: <b>${last ? esc(last.trigger === 'time' ? last.value : last.trigger === 'manual' ? 'manuale' : last.value + ' ' + (TRIGGERS.find((t) => t.v === last.trigger)?.l.split(' ')[1] || '')) : '—'}</b></span>
        <span class="muted">Lo step si attiva quando il valore letto dallo schermo raggiunge la condizione.</span>
      </div>
    </div>
    <div class="timeline">${b.steps.map(stepHtml).join('')}</div>
    <button id="eAddStep" class="btn ghost add-step">+ Aggiungi step</button>`;

  ed.querySelectorAll('[data-f]').forEach((el) =>
    el.addEventListener('input', () => {
      const f = el.dataset.f;
      b[f] = f === 'villagerGoal' ? Number(el.value) || 100 : el.value;
      saveBuilds();
      if (f === 'name' || f === 'civ') renderBuildList();
    })
  );

  ed.querySelectorAll('.step').forEach((row) => {
    const i = Number(row.dataset.i);
    row.querySelectorAll('[data-s]').forEach((el) =>
      el.addEventListener(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', () => {
        const f = el.dataset.s;
        const s = b.steps[i];
        if (el.type === 'checkbox') s[f] = el.checked;
        else if (el.type === 'number') s[f] = Number(el.value) || 0;
        else s[f] = el.value;
        saveBuilds();
        if (f === 'trigger') {
          if (s.trigger === 'manual') s.value = '';
          renderEditor();
        } else if (f === 'at') {
          el.parentElement.classList.toggle('bad', !!s.at && !BuildFormat.clock(s.at));
        } else if (el.type === 'number') {
          el.parentElement.classList.toggle('zero', !Number(el.value));
          row.querySelector('.tot').textContent = RES.reduce((a, [k]) => a + (Number(s[k]) || 0), 0) + ' villager';
        }
      })
    );
    row.querySelectorAll('[data-a]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const a = btn.dataset.a;
        const st = b.steps;
        if (a === 'up' && i > 0) [st[i - 1], st[i]] = [st[i], st[i - 1]];
        if (a === 'down' && i < st.length - 1) [st[i + 1], st[i]] = [st[i], st[i + 1]];
        if (a === 'ins') st.splice(i + 1, 0, newStep(st[i]));
        if (a === 'del') st.splice(i, 1);
        saveBuilds();
        renderEditor();
        renderBuildList();
      })
    );
  });

  $('eAddStep').addEventListener('click', () => {
    b.steps.push(newStep(b.steps[b.steps.length - 1]));
    saveBuilds();
    renderEditor();
    renderBuildList();
    const inputs = ed.querySelectorAll('.step-text');
    inputs[inputs.length - 1]?.focus();
    inputs[inputs.length - 1]?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  });
  $('eActivate').addEventListener('click', () => {
    S.settings.activeBuildId = b.id;
    // la civiltà della build che giochi diventa la tua in Matchup, Mappe e Counter
    const civ = Matchups.findCiv(b.civ);
    if (civ) meSettings().civ = civ.id;
    api.invoke('settings:save', S.settings);
    renderBuildList();
    renderEditor();
  });
  $('eDup').addEventListener('click', () => {
    const copy = JSON.parse(JSON.stringify(b));
    copy.id = newBuildId();
    copy.name = b.name + ' (copia)';
    S.builds.push(copy);
    S.selectedId = copy.id;
    saveBuilds();
    renderBuildList();
    renderEditor();
  });
  $('eShare').addEventListener('click', () => openShareModal(b));
  $('eReview').addEventListener('click', () => openReview(b));
  let armed = false;
  $('eDelete').addEventListener('click', (ev) => {
    const btn = ev.currentTarget;
    if (!armed) {
      armed = true;
      btn.textContent = 'Conferma?';
      btn.classList.add('primary');
      setTimeout(() => {
        armed = false;
        if (btn.isConnected) {
          btn.textContent = 'Elimina';
          btn.classList.remove('primary');
        }
      }, 3000);
      return;
    }
    S.builds = S.builds.filter((x) => x.id !== b.id);
    S.selectedId = S.builds[0]?.id || null;
    saveBuilds();
    renderBuildList();
    renderEditor();
  });
}

$('bNew').addEventListener('click', () => {
  const b = {
    id: newBuildId(),
    name: 'Nuova build',
    civ: '',
    villagerGoal: 100,
    notes: '',
    steps: [{ ...newStep(), trigger: 'time', value: '0:00', food: 6 }],
  };
  S.builds.push(b);
  S.selectedId = b.id;
  S.search = '';
  $('bSearch').value = '';
  saveBuilds();
  renderBuildList();
  renderEditor();
  $('editor').querySelector('.title-input')?.select();
});

$('bImport').addEventListener('click', async () => {
  try {
    const builds = await api.invoke('builds:import');
    if (builds) {
      S.builds = builds;
      S.selectedId = builds[builds.length - 1]?.id ?? null; // file senza build e nessuna build salvata
      renderBuildList();
      renderEditor();
    }
  } catch (e) {
    alert(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
  }
});

// ---------- Form generici ----------

function field(label, path, type = 'number', extra = '') {
  const v = getPath(S.settings, path);
  if (type === 'checkbox') return `<label class="switch"><span>${label}</span><input type="checkbox" data-p="${path}" ${v ? 'checked' : ''} ${extra}></label>`;
  if (type === 'range') {
    const pct = /opacity|volume/.test(path);
    return `<label class="field"><span class="lab">${label}<output>${pct ? Math.round(v * 100) + '%' : v}</output></span>
      <input type="range" data-p="${path}" value="${esc(v)}" ${extra}></label>`;
  }
  return `<label class="field">${label}<input type="${type}" data-p="${path}" value="${esc(v)}" ${extra}></label>`;
}

function card(icon, title, body, desc = '', headExtra = '') {
  return `<div class="card"><div class="card-head"><div class="card-icon">${icon}</div><h2>${title}</h2>${headExtra}</div>
    ${body}${desc ? `<p class="desc">${desc}</p>` : ''}</div>`;
}
const headSwitch = (path) => `<input type="checkbox" data-p="${path}" ${getPath(S.settings, path) ? 'checked' : ''} title="Attiva/disattiva">`;

function bindForm(root) {
  root.querySelectorAll('[data-p]').forEach((el) =>
    el.addEventListener(el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input', () => {
      const p = el.dataset.p;
      let v;
      if (el.type === 'checkbox') v = el.checked;
      else if (el.type === 'number' || el.type === 'range') v = Number(el.value);
      else if (el.dataset.list) v = el.value.split(',').map((x) => x.trim()).filter(Boolean);
      else v = el.value;
      if (el.tagName === 'SELECT' && el.value === '') v = null;
      if (el.type === 'range') {
        const out = el.parentElement.querySelector('output');
        if (out) out.textContent = /opacity|volume/.test(p) ? Math.round(v * 100) + '%' : v;
      }
      setPath(S.settings, p, v);
      saveSettings();
    })
  );
}

function renderAlertsForm() {
  $('alertsForm').innerHTML =
    card(
      '👷',
      'Produzione villager',
      field('Avvisa dopo (secondi senza nuovi villager)', 'alerts.villagerProduction.seconds', 'number', 'min="15" max="120"'),
      'Un villager richiede circa 20 s: con una soglia di 28 s l\'avviso scatta se il centro città resta fermo. Serve la zona “Numero villager”.',
      headSwitch('alerts.villagerProduction.enabled')
    ) +
    card(
      '💤',
      'Villager inattivi',
      field('Tolleranza (secondi)', 'alerts.idleVillagers.graceSeconds', 'number', 'min="0" max="30"'),
      'Serve la zona “Villager inattivi”.',
      headSwitch('alerts.idleVillagers.enabled')
    ) +
    card(
      '💰',
      'Risorse accumulate',
      `<div class="grid2">${field('Soglia', 'alerts.floatingResources.threshold', 'number', 'min="100" step="50"')}${field('Da almeno (s)', 'alerts.floatingResources.graceSeconds', 'number', 'min="0"')}</div>`,
      'Servono le zone delle risorse. Nessun avviso per la risorsa che lo step successivo della build ti fa accumulare (per esempio “Cibo ≥ 800” per l’età).',
      headSwitch('alerts.floatingResources.enabled')
    ) +
    card(
      '🏠',
      'Case',
      field('Avvisa quando mancano (posti liberi)', 'alerts.housing.margin', 'number', 'min="0" max="20"'),
      'Serve la zona “Popolazione”. Si ripete ogni 30 s al massimo, il tempo di costruire una casa; con la popolazione al limite sostituisce l’avviso dei villager.',
      headSwitch('alerts.housing.enabled')
    ) +
    card(
      '📜',
      'Cambio step',
      field('Leggi lo step ad alta voce', 'alerts.stepChange.speak', 'checkbox'),
      'Suono e lampeggio dell\'overlay quando inizia un nuovo step.',
      headSwitch('alerts.stepChange.enabled')
    ) +
    card(
      '🔊',
      'Suoni e voce',
      field('Volume', 'sound.volume', 'range', 'min="0" max="1" step="0.05"') +
        field('Ripeti un avviso attivo ogni (s)', 'alerts.repeatSeconds', 'number', 'min="3" max="120"') +
        field('Voce sintetica', 'sound.voice', 'checkbox') +
        field('Lingua della voce', 'sound.voiceLang', 'text') +
        `<div class="test-row"><span class="muted" style="width:100%;font-size:12.5px">Prova gli avvisi (l'audio esce dall'overlay):</span>
        <button class="btn sm" data-test="villagers">👷 Villager</button><button class="btn sm" data-test="idle">💤 Inattivi</button>
        <button class="btn sm" data-test="float">💰 Risorse</button><button class="btn sm" data-test="house">🏠 Case</button><button class="btn sm" data-test="step">📜 Step</button></div>`
    );
  bindForm($('alertsForm'));
  $('alertsForm').querySelectorAll('[data-test]').forEach((b) => b.addEventListener('click', () => api.invoke('overlay:testAlert', b.dataset.test)));
}

function renderSettingsForm() {
  const dispOpts = [`<option value="">Schermo principale</option>`]
    .concat(S.displays.map((d) => `<option value="${d.id}" ${String(S.settings.displayId) === d.id ? 'selected' : ''}>${esc(d.label)}</option>`))
    .join('');
  $('settingsForm').innerHTML =
    card(
      '🎮',
      'Gioco',
      `<label class="field">Processi da rilevare (separati da virgola)<input type="text" data-p="processNames" data-list="1" value="${esc(S.settings.processNames.join(', '))}"></label>
       <label class="field">Schermo del gioco<select data-p="displayId">${dispOpts}</select></label>
       ${field('Intervallo di lettura (ms)', 'scanIntervalMs', 'number', 'min="500" step="100"')}
       ${field('Riparti dallo step 1 quando inizia una nuova partita', 'autoResetMatch', 'checkbox')}`,
      "La nuova partita si riconosce quando l'orologio torna a 0:00, oppure quando l'HUD ricompare dopo un menu con 8 villager o meno. In alternativa usa il pulsante “Nuova partita” o la scorciatoia."
    ) +
    card(
      '🪟',
      'Overlay: comportamento',
      field('Mostra automaticamente con il gioco aperto', 'overlay.autoShow', 'checkbox') +
        field("Nascondi l'overlay da screenshot e streaming", 'overlay.hideFromCapture', 'checkbox') +
        field('Step successivi mostrati', 'overlay.stepsAhead', 'number', 'min="0" max="10"'),
      "Se mostri l'overlay su OBS disattivando l'opzione “Nascondi”, l'overlay non deve coprire le zone di lettura."
    ) +
    card(
      '📐',
      'Overlay: posizione e aspetto',
      `<div class="grid2">${field('Dal bordo sinistro (px)', 'overlay.x')}${field("Dall'alto (px)", 'overlay.y')}
        ${field('Larghezza (px)', 'overlay.width', 'number', 'min="200"')}${field('Altezza (px)', 'overlay.height', 'number', 'min="150"')}</div>` +
        field('Opacità sfondo', 'overlay.opacity', 'range', 'min="0" max="1" step="0.05"') +
        field('Dimensione testo (px)', 'overlay.fontSize', 'range', 'min="10" max="26" step="1"')
    ) +
    card(
      '⌨️',
      'Scorciatoie globali',
      `<div class="grid2">${field('Step successivo', 'hotkeys.next', 'text')}${field('Step precedente', 'hotkeys.prev', 'text')}
        ${field('Mostra/nascondi overlay', 'hotkeys.toggleOverlay', 'text')}${field('Nuova partita (reset build)', 'hotkeys.resetTimer', 'text')}</div>`,
      'Formato: <code>Control+Alt+Right</code>, <code>F9</code>, <code>Shift+F10</code>. Scegli tasti che non usi in AoE4.'
    );
  bindForm($('settingsForm'));
}

// ---------- Calibrazione ----------

const canvas = $('calibCanvas');
const ctx = canvas.getContext('2d');
const img = new Image();
let drag = null;

function renderRegionList() {
  $('regionList').innerHTML = REGIONS.map((r) => {
    const set = !!S.settings.regions[r.key];
    return `<div class="region ${S.selRegion === r.key ? 'sel' : ''}" data-k="${r.key}">
      <span class="dot" style="background:${r.color}"></span>
      <span class="lbl">${r.label}<small>${r.hint}</small></span>
      ${set ? `<span class="tag ok">✔</span><button class="icon-btn danger" data-clear="${r.key}" title="Rimuovi zona">✕</button>` : '<span class="tag">da fare</span>'}
    </div>`;
  }).join('');
  $('regionList').querySelectorAll('.region').forEach((el) =>
    el.addEventListener('click', (e) => {
      if (e.target.dataset.clear) {
        S.settings.regions[e.target.dataset.clear] = null;
        saveSettings();
      } else S.selRegion = el.dataset.k;
      renderRegionList();
      drawCanvas();
    })
  );
}

function renderOcrForm() {
  $('ocrForm').innerHTML = card(
    '🔍',
    'Lettura',
    field('Soglia di luminosità', 'ocr.threshold', 'range', 'min="40" max="240" step="5"') +
      field('Testo chiaro su sfondo scuro', 'ocr.lightText', 'checkbox'),
    "Se la lettura sbaglia, regola la soglia e rifai il test: nell'immagine elaborata le cifre devono risultare nere e pulite su fondo bianco. Se una sola zona sbaglia, regola la sua soglia nel risultato del test."
  );
  bindForm($('ocrForm'));
}

function drawCanvas() {
  if (!S.shot) {
    $('canvasEmpty').hidden = false;
    return;
  }
  $('canvasEmpty').hidden = true;
  const zoom = Number($('calibZoom').value) || 1;
  const wrapW = Math.min(S.shot.width, ($('canvasWrap').clientWidth || 900) * zoom);
  const wantH = Math.round((wrapW * S.shot.height) / S.shot.width);
  if (canvas.width !== wrapW || canvas.height !== wantH) {
    canvas.width = wrapW;
    canvas.height = wantH;
    canvas.style.width = wrapW + 'px';
    canvas.style.height = wantH + 'px';
  }
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  for (const r of REGIONS) {
    const reg = S.settings.regions[r.key];
    if (!reg) continue;
    const [x, y, w, h] = [reg.x * canvas.width, reg.y * canvas.height, reg.w * canvas.width, reg.h * canvas.height];
    ctx.fillStyle = r.color + '33';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = r.color;
    ctx.lineWidth = r.key === S.selRegion ? 2.5 : 1.5;
    ctx.strokeRect(x, y, w, h);
    ctx.font = '600 11px Segoe UI';
    const tw = ctx.measureText(r.label).width + 8;
    ctx.fillStyle = r.color;
    ctx.fillRect(x, y - 16, tw, 15);
    ctx.fillStyle = '#111';
    ctx.fillText(r.label, x + 4, y - 5);
  }
  if (drag) {
    ctx.setLineDash([5, 3]);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(drag.x0, drag.y0, drag.x1 - drag.x0, drag.y1 - drag.y0);
    ctx.setLineDash([]);
  }
}

function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) * canvas.width) / r.width, y: ((e.clientY - r.top) * canvas.height) / r.height };
}
canvas.addEventListener('mousedown', (e) => {
  if (!S.shot) return;
  const p = canvasPos(e);
  drag = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
});
window.addEventListener('mousemove', (e) => {
  if (!drag) return;
  const p = canvasPos(e);
  drag.x1 = Math.max(0, Math.min(canvas.width, p.x));
  drag.y1 = Math.max(0, Math.min(canvas.height, p.y));
  drawCanvas();
});
window.addEventListener('mouseup', () => {
  if (!drag) return;
  const x = Math.min(drag.x0, drag.x1);
  const y = Math.min(drag.y0, drag.y1);
  const w = Math.abs(drag.x1 - drag.x0);
  const h = Math.abs(drag.y1 - drag.y0);
  drag = null;
  if (w > 4 && h > 4) {
    S.settings.regions[S.selRegion] = { x: x / canvas.width, y: y / canvas.height, w: w / canvas.width, h: h / canvas.height };
    saveSettings();
    const next = REGIONS.find((r) => !S.settings.regions[r.key]);
    if (next) S.selRegion = next.key;
    renderRegionList();
  }
  drawCanvas();
});
window.addEventListener('resize', drawCanvas);
$('calibZoom').addEventListener('change', () => {
  drawCanvas();
  // a zoom alto mostra subito la parte bassa sinistra, dove si trova l'HUD dell'economia
  const w = $('canvasWrap');
  if (Number($('calibZoom').value) > 1) w.scrollTop = w.scrollHeight;
});

$('btnCapture').addEventListener('click', async () => {
  const delay = Number($('capDelay').value);
  $('calibMsg').textContent = delay ? `Passa al gioco: cattura tra ${delay / 1000} s…` : 'Cattura…';
  try {
    S.shot = await api.invoke('capture:screenshot', delay);
    img.onload = () => {
      drawCanvas();
      const w = $('canvasWrap');
      w.scrollTop = w.scrollHeight;
      w.scrollLeft = 0;
    };
    img.src = S.shot.dataUrl;
    $('calibMsg').textContent = `Catturato ${S.shot.width}×${S.shot.height}`;
  } catch (e) {
    $('calibMsg').textContent = 'Errore: ' + e.message;
  }
});

// Valore letto da mostrare nel test, con gli errori di zona più comuni spiegati
function ocrValueText(key, x) {
  if (x.value === null) {
    if (key === 'villagers' && /\d+\/\d+/.test(x.raw)) return 'è la popolazione';
    return 'non letto';
  }
  if (key === 'clock') return fmtTime(x.value);
  if (key === 'pop') return `${x.value[0]}/${x.value[1]}`;
  return x.value;
}

// Risultato del test di lettura: ritaglio, immagine elaborata, valore e soglia di ogni zona
function ocrResultsHtml(res) {
  const zones = S.settings.ocr.zones || {};
  return (
    REGIONS.filter((r) => res[r.key])
      .map((r) => {
        const x = res[r.key];
        const own = zones[r.key] !== undefined;
        const pop = r.key === 'villagers' && x.value === null && /\d+\/\d+/.test(x.raw);
        return `<div class="ocr-card ${x.value === null ? 'fail' : ''}"><b>${r.label}</b>
          <div class="imgs"><img src="${x.crop}" alt="ritaglio"><img src="${x.processed}" alt="elaborato"></div>
          <div><span class="v">${esc(ocrValueText(r.key, x))}</span> <span class="muted">testo “${esc(x.raw)}”</span></div>
          ${pop ? '<p class="ocr-warn">Questa zona contiene la popolazione, che conta anche i soldati: seleziona solo il contatore dei villager (la popolazione ha la sua zona).</p>' : ''}
          <label class="ocr-th" title="Soglia di luminosità solo per questa zona">Soglia
            <input type="range" min="40" max="240" step="5" data-zone="${r.key}" value="${x.threshold}">
            <b>${x.threshold}</b>${own ? `<button class="btn sm ghost" data-zone-reset="${r.key}" title="Usa la soglia generale (${S.settings.ocr.threshold})">generale</button>` : '<span class="muted">generale</span>'}
          </label></div>`;
      })
      .join('') || '<p class="muted">Nessuna zona impostata.</p>'
  );
}

async function runOcrTest() {
  $('calibMsg').textContent = 'Lettura in corso (la prima volta scarica il modello OCR)…';
  try {
    const res = await api.invoke('ocr:test', { regions: S.settings.regions, ocr: S.settings.ocr });
    $('ocrResults').innerHTML = ocrResultsHtml(res);
    $('calibMsg').textContent = '';
  } catch (e) {
    $('calibMsg').textContent = 'Errore: ' + e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  }
}
$('btnOcrTest').addEventListener('click', runOcrTest);

// Soglia per singola zona: si salva al rilascio del cursore e la lettura si ripete subito
$('ocrResults').addEventListener('input', (e) => {
  if (e.target.dataset.zone) e.target.nextElementSibling.textContent = e.target.value;
});
$('ocrResults').addEventListener('change', (e) => {
  const k = e.target.dataset.zone;
  if (!k) return;
  S.settings.ocr.zones ||= {};
  S.settings.ocr.zones[k] = Number(e.target.value);
  saveSettings();
  runOcrTest();
});
$('ocrResults').addEventListener('click', (e) => {
  const k = e.target.closest('[data-zone-reset]')?.dataset.zoneReset;
  if (!k) return;
  e.preventDefault();
  delete S.settings.ocr.zones?.[k];
  saveSettings();
  runOcrTest();
});

// ---------- Aggiornamenti ----------

function renderUpdate(u) {
  if (!u) return;
  $('updVersion').textContent = u.version;
  const msg = $('updMsg');
  msg.classList.toggle('err', u.status === 'error');
  const texts = {
    disabled: u.reason,
    idle: "L'app controlla da sola all'avvio e ogni 4 ore.",
    checking: 'Controllo in corso…',
    latest: 'Hai già la versione più recente.',
    downloading: `Download della versione ${u.newVersion || ''}… ${u.percent || 0}%`,
    ready: `La versione ${u.newVersion} è pronta: premi “Riavvia e aggiorna” (oppure si installa alla chiusura).`,
    error: 'Controllo non riuscito: ' + (u.error || 'errore sconosciuto'),
  };
  msg.textContent = texts[u.status] || '';
  $('updBar').hidden = u.status !== 'downloading';
  $('updBar').firstElementChild.style.width = (u.percent || 0) + '%';
  const check = $('btnUpdCheck');
  check.disabled = u.status === 'checking' || u.status === 'downloading';
  check.textContent = u.status === 'checking' ? 'Controllo…' : u.status === 'downloading' ? 'Download…' : 'Controlla aggiornamenti';
  const ready = u.status === 'ready';
  const install = $('btnUpdInstall');
  install.hidden = !ready;
  install.textContent = `⬆️ Riavvia e aggiorna alla ${u.newVersion}`;
  const side = $('btnUpdateReady');
  side.hidden = !ready;
  side.textContent = `⬆️ Aggiorna alla ${u.newVersion}`;
}

$('btnUpdCheck').addEventListener('click', async () => {
  const cur = await api.invoke('update:get');
  if (cur.status !== 'disabled') renderUpdate({ ...cur, status: 'checking' });
  renderUpdate(await api.invoke('update:check'));
});
$('btnUpdInstall').addEventListener('click', () => api.invoke('update:install'));
$('btnUpdateReady').addEventListener('click', () => api.invoke('update:install'));

// ---------- Avvio ----------

(async function init() {
  const all = await api.invoke('app:getAll');
  S.settings = all.settings;
  S.builds = all.builds;
  S.displays = all.displays;
  S.status = all.status;
  S.selectedId = S.settings.activeBuildId || S.builds[0]?.id || null;
  renderStatus();
  renderBuildList();
  renderEditor();
  renderAlertsForm();
  renderSettingsForm();
  renderRegionList();
  renderOcrForm();
  api.on('status', (s) => {
    S.status = s;
    renderStatus();
  });
  if (all.coach) renderLive(all.coach);
  api.on('coach:state', renderLive);
  api.on('update:state', renderUpdate);
  renderUpdate(await api.invoke('update:get'));
})();
