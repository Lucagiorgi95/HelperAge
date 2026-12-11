// Condivisione delle build tramite codice testuale e ripasso pre-partita.
// Usa le variabili globali di app.js: S, $, esc, fmtTime, TRIGGERS, RES, newBuildId, saveBuilds, renderBuildList, renderEditor.

// =====================================================================
// Modale generica
// =====================================================================

let modalClose = null;

function openModal(html, { wide = false, onClose } = {}) {
  closeModal();
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
    <button class="icon-btn modal-x" title="Chiudi (Esc)">✕</button>${html}</div>`;
  document.body.appendChild(back);
  const m = back.querySelector('.modal');
  const close = () => {
    if (!back.isConnected) return;
    document.removeEventListener('keydown', onKey, true);
    onClose?.();
    back.classList.add('closing');
    setTimeout(() => back.remove(), 160);
    modalClose = null;
  };
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };
  document.addEventListener('keydown', onKey, true);
  back.addEventListener('mousedown', (e) => e.target === back && close());
  m.querySelector('.modal-x').addEventListener('click', close);
  modalClose = close;
  return m;
}

function closeModal() {
  modalClose?.();
}

const cleanErr = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

// =====================================================================
// Codice di condivisione: HAGE1-<base64url(deflate(json))>
// =====================================================================

const SHARE_PREFIX = 'HAGE1-';
// Validazione e conversione dei formati: renderer/app/buildFormat.js (condiviso con il processo principale)
const { RES_KEYS, clip, sanitizeBuild, parseBuilds } = BuildFormat;

// Formato compatto: gli step diventano array per accorciare il codice.
function packBuild(b) {
  return {
    n: b.name,
    c: b.civ || '',
    a: b.author || '',
    g: b.villagerGoal ?? 100,
    o: b.notes || '',
    // il tempo previsto va in fondo: i codici creati prima restano validi
    s: b.steps.map((s) => [s.trigger, s.value ?? '', s.text ?? '', ...RES_KEYS.map((k) => Number(s[k]) || 0), s.at || '']),
  };
}
function unpackBuild(p) {
  if (!p || !Array.isArray(p.s)) throw new Error('Il codice non contiene una build valida.');
  return {
    name: p.n,
    civ: p.c,
    author: p.a,
    villagerGoal: p.g,
    notes: p.o,
    steps: p.s.map((a) => {
      const s = { trigger: a?.[0], value: a?.[1], text: a?.[2] };
      RES_KEYS.forEach((k, i) => (s[k] = a?.[3 + i]));
      s.at = a?.[3 + RES_KEYS.length];
      return s;
    }),
  };
}

async function streamBytes(bytes, stream) {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}
function toB64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(str) {
  const b = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

async function encodeBuild(b) {
  const json = new TextEncoder().encode(JSON.stringify(packBuild(sanitizeBuild(b))));
  return SHARE_PREFIX + toB64url(await streamBytes(json, new CompressionStream('deflate-raw')));
}

async function decodeBuild(code) {
  const m = String(code || '').replace(/\s+/g, '').match(/HAGE1-([A-Za-z0-9_-]+)/);
  if (!m) throw new Error('Codice non riconosciuto: deve iniziare con “HAGE1-”.');
  let json;
  try {
    const bytes = await streamBytes(fromB64url(m[1]), new DecompressionStream('deflate-raw'));
    if (bytes.length > 512 * 1024) throw new Error();
    json = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error('Codice incompleto o danneggiato: controlla di averlo copiato tutto.');
  }
  return sanitizeBuild(unpackBuild(json));
}

const copyText = (t) => api.invoke('clipboard:write', t);

function buildPreview(b) {
  return `<div class="share-preview">
    <div class="avatar" style="background:${civColor(b.civ || b.name)}">${esc(initials(b.civ || b.name))}</div>
    <div class="grow">
      <div class="t">${esc(b.name)}</div>
      <div class="s">${esc(b.civ || 'Qualsiasi civiltà')} · ${b.steps.length} step${b.author ? ' · di ' + esc(b.author) : ''}</div>
    </div>
  </div>
  <ol class="mini-steps">${b.steps
    .slice(0, 6)
    .map((s) => `<li><span class="trig">${esc(trigText(s))}</span> ${esc(s.text || '—')}</li>`)
    .join('')}${b.steps.length > 6 ? `<li class="more">…e altri ${b.steps.length - 6} step</li>` : ''}</ol>`;
}

async function openShareModal(b) {
  const m = openModal(`
    <div class="modal-head"><div class="modal-icon">🔗</div><div><h2>Condividi build</h2>
    <p class="muted">Copia il codice e incollalo dove vuoi: Discord, Reddit, chat. Chi lo riceve lo importa con “Incolla codice”.</p></div></div>
    ${buildPreview(sanitizeBuild(b))}
    <label class="field">Il tuo nome (facoltativo, appare come autore)<input id="shAuthor" maxlength="40" value="${esc(b.author || '')}" placeholder="es. Luca"></label>
    <div class="code-box"><code id="shCode">Generazione…</code></div>
    <div class="modal-actions">
      <span class="muted" id="shInfo"></span>
      <button class="btn" id="shFile">Salva come file</button>
      <button class="btn primary" id="shCopy">📋 Copia codice</button>
    </div>`);
  let code = '';
  const refresh = async () => {
    code = await encodeBuild(b);
    m.querySelector('#shCode').textContent = code;
    m.querySelector('#shInfo').textContent = `${code.length} caratteri`;
  };
  await refresh();
  m.querySelector('#shAuthor').addEventListener(
    'input',
    debounce((e) => {
      b.author = clip(e.target.value.trim(), 40);
      saveBuilds();
      refresh();
    }, 250)
  );
  m.querySelector('#shCopy').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    await copyText(code);
    btn.textContent = '✔ Copiato!';
    btn.classList.add('ok');
    setTimeout(() => {
      btn.textContent = '📋 Copia codice';
      btn.classList.remove('ok');
    }, 1800);
  });
  m.querySelector('#shFile').addEventListener('click', () => api.invoke('builds:export', [b.id]));
}

// Testo incollato: codice HAGE1-… oppure JSON (HelperAGE o aoe4guides.com). Restituisce un array di build.
async function parsePasted(text) {
  const t = text.trim();
  if (/^[[{]/.test(t)) return parseBuilds(t);
  return [await decodeBuild(t)];
}
const looksLikeBuild = (t) => /HAGE1-/.test(t) || (/^\s*[[{]/.test(t) && /"(build_order|steps)"\s*:/.test(t));

function openPasteModal(initial = '') {
  const m = openModal(`
    <div class="modal-head"><div class="modal-icon">📥</div><div><h2>Incolla build</h2>
    <p class="muted">Incolla un codice <code>HAGE1-…</code> ricevuto da un altro giocatore, oppure il JSON di una build
    (anche esportato da <b>aoe4guides.com</b>).</p></div></div>
    <textarea id="psCode" rows="5" placeholder="HAGE1-…  oppure  { &quot;name&quot;: …, &quot;build_order&quot;: [ … ] }" spellcheck="false"></textarea>
    <div id="psOut" class="ps-out"></div>
    <div class="modal-actions">
      <button class="btn ghost" id="psClip">Leggi dagli appunti</button>
      <span class="grow"></span>
      <button class="btn primary" id="psAdd" disabled>Aggiungi alla libreria</button>
    </div>`);
  const ta = m.querySelector('#psCode');
  const out = m.querySelector('#psOut');
  const add = m.querySelector('#psAdd');
  let parsed = null;
  const check = async () => {
    parsed = null;
    add.disabled = true;
    const v = ta.value.trim();
    if (!v) {
      out.innerHTML = '';
      return;
    }
    try {
      parsed = await parsePasted(v);
      if (ta.value.trim() !== v) return;
      out.innerHTML =
        buildPreview(parsed[0]) + (parsed.length > 1 ? `<p class="muted">…e altre ${parsed.length - 1} build nello stesso testo.</p>` : '');
      add.textContent = parsed.length > 1 ? `Aggiungi ${parsed.length} build` : 'Aggiungi alla libreria';
      add.disabled = false;
    } catch (e) {
      out.innerHTML = `<div class="ps-err">⚠ ${esc(cleanErr(e))}</div>`;
    }
  };
  ta.addEventListener('input', debounce(check, 200));
  m.querySelector('#psClip').addEventListener('click', async () => {
    ta.value = await api.invoke('clipboard:read');
    check();
  });
  add.addEventListener('click', () => {
    if (!parsed) return;
    const taken = new Set(S.builds.map((x) => x.name));
    for (const p of parsed) {
      let name = p.name;
      if (taken.has(name)) name += ' (importata)';
      taken.add(name);
      const b = { ...p, name, id: newBuildId() };
      S.builds.push(b);
      S.selectedId = b.id;
    }
    saveBuilds();
    renderBuildList();
    renderEditor();
    closeModal();
  });
  ta.value = initial;
  if (initial) check();
  ta.focus();
}

$('bPaste').addEventListener('click', async () => {
  // se negli appunti c'è già un codice, lo precompila
  let clipText = '';
  try {
    clipText = await api.invoke('clipboard:read');
  } catch {
    /* appunti non disponibili */
  }
  openPasteModal(looksLikeBuild(clipText) ? clipText.trim() : '');
});

// =====================================================================
// Ripasso pre-partita
// =====================================================================

const ICO = {
  play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><rect x="6.5" y="5.5" width="4" height="13" rx="1" fill="currentColor" stroke="none"/><rect x="13.5" y="5.5" width="4" height="13" rx="1" fill="currentColor" stroke="none"/></svg>',
  prev: '<svg viewBox="0 0 24 24"><path d="M6 6v12"/><path d="M18 6.5v11L9.5 12z" fill="currentColor"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M18 6v12"/><path d="M6 6.5v11l8.5-5.5z" fill="currentColor"/></svg>',
};
const RES_ICO = Object.fromEntries(RES.map(([k, i]) => [k, i]));

function trigText(s) {
  if (s.trigger === 'villagers') return `👷 a ${s.value} villager`;
  if (s.trigger === 'time') return `⏱ alle ${s.value}`;
  if (s.trigger === 'manual') return '✋ manuale';
  return `${RES_ICO[s.trigger] || ''} a ${s.value}`;
}

function parseClock(v) {
  const m = String(v || '').match(/^(\d{1,3}):(\d{2})$/);
  return m ? +m[1] * 60 + +m[2] : null;
}

// Tempo di ogni step: l'orario degli step a tempo, altrimenti il tempo previsto della build (at);
// solo se manca è stimato (~20 s per villager a partire da 6, oppure 25 s dopo lo step precedente).
const hasPlannedTime = (s) => s.trigger === 'time' || !!BuildFormat.clock(s.at);
function estimateTimes(steps) {
  let prev = 0;
  return steps.map((s, i) => {
    let t;
    if (s.trigger === 'time') t = parseClock(s.value);
    else if (BuildFormat.clock(s.at)) t = parseClock(BuildFormat.clock(s.at));
    else if (s.trigger === 'villagers' && Number(s.value)) t = (Number(s.value) - 6) * 20;
    if (t === null || t === undefined || Number.isNaN(t)) t = i === 0 ? 0 : prev + 25;
    t = Math.max(prev, t);
    prev = t;
    return t;
  });
}

function distHtml(s) {
  const parts = RES.filter(([k]) => Number(s[k]) > 0).map(([k, i, l]) => `<span class="rv-res" title="${l}">${i} ${Number(s[k])}</span>`);
  return parts.length ? `<div class="rv-dist">${parts.join('')}</div>` : '';
}

function speak(text) {
  if (!('speechSynthesis' in window) || !text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = S.settings.sound?.voiceLang || 'it-IT';
  u.volume = Number(S.settings.sound?.volume ?? 0.7);
  u.rate = 1.05;
  const v = speechSynthesis.getVoices().find((x) => x.lang === u.lang);
  if (v) u.voice = v;
  speechSynthesis.speak(u);
}

function openReview(b) {
  if (!b?.steps?.length) return;
  const steps = b.steps;
  const times = estimateTimes(steps);
  const total = Math.max(times[times.length - 1] + 30, 60);
  const guessed = steps.filter((s) => !hasPlannedTime(s)).length;

  const R = {
    mode: 'play',
    i: 0,
    clock: 0,
    playing: false,
    speed: 5,
    voice: !!S.settings.sound?.voice,
    raf: 0,
    last: 0,
    // quiz
    order: steps.map((_, k) => k),
    q: 0,
    revealed: false,
    results: {},
  };

  const m = openModal(
    `<div class="rv">
      <header class="rv-head">
        <div class="avatar" style="background:${civColor(b.civ || b.name)}">${esc(initials(b.civ || b.name))}</div>
        <div class="grow"><div class="rv-kicker">Ripasso pre-partita</div><h2 class="rv-title">${esc(b.name)}</h2></div>
        <div class="seg" id="rvMode">
          <button data-m="play" class="on">▶ Scorrimento</button><button data-m="quiz">🧠 Quiz</button>
        </div>
      </header>
      <div id="rvBody"></div>
    </div>`,
    {
      wide: true,
      onClose: () => {
        cancelAnimationFrame(R.raf);
        speechSynthesis.cancel();
        document.removeEventListener('keydown', onKey);
      },
    }
  );
  const body = m.querySelector('#rvBody');

  m.querySelectorAll('#rvMode button').forEach((btn) =>
    btn.addEventListener('click', () => {
      R.mode = btn.dataset.m;
      m.querySelectorAll('#rvMode button').forEach((x) => x.classList.toggle('on', x === btn));
      stop();
      speechSynthesis.cancel();
      if (R.mode === 'quiz') resetQuiz(steps.map((_, k) => k));
      render();
    })
  );

  // ---------------- Scorrimento ----------------

  function stop() {
    R.playing = false;
    cancelAnimationFrame(R.raf);
  }

  function goTo(i, { fromClock = false, announce = true } = {}) {
    i = Math.max(0, Math.min(steps.length - 1, i));
    const changed = i !== R.i;
    R.i = i;
    if (!fromClock) R.clock = times[i];
    if (changed || !fromClock) {
      renderPlay(changed);
      if (announce && R.voice) speak(steps[i].text);
    } else updateRail();
  }

  function tick(now) {
    const dt = (now - R.last) / 1000;
    R.last = now;
    R.clock = Math.min(total, R.clock + dt * R.speed);
    let i = R.i;
    while (i < steps.length - 1 && R.clock >= times[i + 1]) i++;
    if (i !== R.i) goTo(i, { fromClock: true });
    else updateRail();
    if (R.clock >= total) {
      stop();
      renderPlay(false);
      return;
    }
    R.raf = requestAnimationFrame(tick);
  }

  function togglePlay() {
    if (R.playing) stop();
    else {
      if (R.clock >= total) {
        R.clock = 0;
        R.i = 0;
        renderPlay(true);
      }
      R.playing = true;
      R.last = performance.now();
      R.raf = requestAnimationFrame(tick);
      if (R.voice && R.clock === times[R.i]) speak(steps[R.i].text);
    }
    m.querySelector('#rvPlay').innerHTML = R.playing ? ICO.pause : ICO.play;
    m.querySelector('#rvPlay').classList.toggle('on', R.playing);
  }

  function updateRail() {
    const clk = m.querySelector('#rvClock');
    if (!clk) return;
    clk.textContent = fmtTime(R.clock);
    m.querySelector('#rvFill').style.width = (R.clock / total) * 100 + '%';
    const next = steps[R.i + 1];
    const bar = m.querySelector('#rvNextBar i');
    if (bar) {
      const span = next ? times[R.i + 1] - times[R.i] : 1;
      const p = next ? (R.clock - times[R.i]) / (span || 1) : 1;
      bar.style.width = Math.max(0, Math.min(1, p)) * 100 + '%';
    }
  }

  function renderPlay(animate) {
    const s = steps[R.i];
    const nx = steps[R.i + 1];
    body.innerHTML = `
      <div class="rv-stage">
        <div class="rv-clockbox">
          <div class="rv-clock" id="rvClock">${fmtTime(R.clock)}</div>
          <div class="rv-sub">${guessed ? 'tempo stimato' : 'tempo previsto'}</div>
          <div class="rv-count"><b>${R.i + 1}</b> / ${steps.length}</div>
        </div>
        <div class="rv-card ${animate ? 'enter' : ''}">
          <div class="rv-trig">${esc(trigText(s))}</div>
          <div class="rv-text">${esc(s.text || '—')}</div>
          ${distHtml(s)}
          ${nx ? `<div class="rv-nextbar" id="rvNextBar"><b><i></i></b></div>` : '<div class="rv-end">🏁 Ultimo step della build</div>'}
        </div>
      </div>
      ${nx ? `<div class="rv-next"><span class="rv-next-lbl">Poi</span><span class="trig">${esc(trigText(nx))}</span> ${esc(nx.text || '—')}</div>` : ''}
      <div class="rv-rail">
        <div class="rv-track"><div class="rv-fill" id="rvFill"></div></div>
        ${times
          .map(
            (t, k) =>
              `<button class="rv-dot ${k < R.i ? 'done' : ''} ${k === R.i ? 'cur' : ''}" style="left:${(t / total) * 100}%" data-k="${k}" title="Step ${k + 1} · ${fmtTime(t)}"></button>`
          )
          .join('')}
      </div>
      <div class="rv-controls">
        <button class="rv-btn" id="rvPrev" title="Step precedente (←)">${ICO.prev}</button>
        <button class="rv-btn big ${R.playing ? 'on' : ''}" id="rvPlay" title="Avvia / pausa (Spazio)">${R.playing ? ICO.pause : ICO.play}</button>
        <button class="rv-btn" id="rvNext" title="Step successivo (→)">${ICO.next}</button>
        <label class="inline rv-opt">Velocità
          <select id="rvSpeed">${[1, 2, 5, 10, 20].map((v) => `<option value="${v}" ${v === R.speed ? 'selected' : ''}>${v}×</option>`).join('')}</select>
        </label>
        <label class="switch rv-opt"><span>Voce</span><input type="checkbox" id="rvVoice" ${R.voice ? 'checked' : ''}></label>
      </div>
      <p class="rv-hint">${
        guessed
          ? `Tempi dalla build; ${guessed === steps.length ? 'nessuno step ha' : `${guessed} step su ${steps.length} non ${guessed === 1 ? 'ha' : 'hanno'}`} un tempo previsto: per questi è stimato (~20 s per villager).`
          : 'Tempi previsti dalla build.'
      } Tasti: ← → per gli step, Spazio per avviare.</p>`;
    updateRail();
    m.querySelector('#rvPrev').addEventListener('click', () => goTo(R.i - 1));
    m.querySelector('#rvNext').addEventListener('click', () => goTo(R.i + 1));
    m.querySelector('#rvPlay').addEventListener('click', togglePlay);
    m.querySelector('#rvSpeed').addEventListener('change', (e) => (R.speed = Number(e.target.value)));
    m.querySelector('#rvVoice').addEventListener('change', (e) => {
      R.voice = e.target.checked;
      if (!R.voice) speechSynthesis.cancel();
    });
    m.querySelectorAll('.rv-dot').forEach((d) => d.addEventListener('click', () => goTo(Number(d.dataset.k))));
  }

  // ---------------- Quiz ----------------

  function resetQuiz(order) {
    R.order = order;
    R.q = 0;
    R.revealed = false;
    R.results = {};
  }

  function answer(ok) {
    if (!R.revealed) return;
    R.results[R.order[R.q]] = ok;
    R.q++;
    R.revealed = false;
    renderQuiz(true);
  }

  function reveal() {
    if (R.revealed || R.q >= R.order.length) return;
    R.revealed = true;
    renderQuiz(false);
    if (R.voice) speak(steps[R.order[R.q]].text);
  }

  function renderQuiz(animate) {
    const dots = R.order
      .map((k, n) => `<span class="qz-dot ${R.results[k] === true ? 'ok' : R.results[k] === false ? 'ko' : n === R.q ? 'cur' : ''}"></span>`)
      .join('');

    if (R.q >= R.order.length) {
      const wrong = R.order.filter((k) => R.results[k] === false);
      const okN = R.order.length - wrong.length;
      const pct = Math.round((okN / R.order.length) * 100);
      const verdict = pct === 100 ? 'Perfetto, sei pronto! 🏆' : pct >= 75 ? 'Quasi, ottimo lavoro! ⚔️' : pct >= 50 ? 'Buona base, ripassa gli errori.' : 'Serve ancora un po\' di ripasso.';
      body.innerHTML = `
        <div class="qz-dots">${dots}</div>
        <div class="qz-result">
          <div class="qz-ring" style="--p:${pct}"><div><b>${okN}</b><span>/ ${R.order.length}</span></div></div>
          <div class="qz-verdict">${verdict}</div>
          ${
            wrong.length
              ? `<div class="qz-wrong"><h3>Da ripassare</h3><ol>${wrong
                  .map((k) => `<li><span class="trig">Step ${k + 1} · ${esc(trigText(steps[k]))}</span> ${esc(steps[k].text || '—')}</li>`)
                  .join('')}</ol></div>`
              : ''
          }
          <div class="modal-actions center">
            ${wrong.length ? `<button class="btn primary" id="qzWrong">Ripeti solo gli errori (${wrong.length})</button>` : ''}
            <button class="btn ${wrong.length ? '' : 'primary'}" id="qzAgain">Ricomincia da capo</button>
          </div>
        </div>`;
      m.querySelector('#qzWrong')?.addEventListener('click', () => {
        resetQuiz(wrong);
        renderQuiz(true);
      });
      m.querySelector('#qzAgain').addEventListener('click', () => {
        resetQuiz(steps.map((_, k) => k));
        renderQuiz(true);
      });
      return;
    }

    const k = R.order[R.q];
    const s = steps[k];
    const prev = steps[k - 1];
    body.innerHTML = `
      <div class="qz-dots">${dots}</div>
      <div class="qz-stage ${animate ? 'enter' : ''}">
        <div class="qz-meta">Domanda ${R.q + 1} di ${R.order.length} · step ${k + 1}</div>
        ${prev ? `<div class="qz-prev"><span class="trig">Prima:</span> ${esc(prev.text || '—')}</div>` : '<div class="qz-prev"><span class="trig">Inizio partita</span></div>'}
        <div class="qz-q">${esc(trigText(s))}</div>
        <div class="qz-ask">Cosa devi fare?</div>
        <div class="qz-answer ${R.revealed ? 'shown' : ''}">
          <div class="rv-text">${esc(s.text || '—')}</div>
          ${distHtml(s)}
          ${R.revealed ? '' : '<div class="qz-veil">Pensa alla risposta, poi scoprila</div>'}
        </div>
        <div class="modal-actions center">
          ${
            R.revealed
              ? `<button class="btn qz-ko" id="qzKo">✗ Da ripassare <kbd>2</kbd></button><button class="btn qz-ok" id="qzOk">✓ Lo sapevo <kbd>1</kbd></button>`
              : `<button class="btn primary" id="qzShow">Mostra risposta <kbd>Spazio</kbd></button>`
          }
        </div>
      </div>`;
    m.querySelector('#qzShow')?.addEventListener('click', reveal);
    m.querySelector('#qzOk')?.addEventListener('click', () => answer(true));
    m.querySelector('#qzKo')?.addEventListener('click', () => answer(false));
  }

  function render() {
    if (R.mode === 'play') renderPlay(true);
    else renderQuiz(true);
  }

  function onKey(e) {
    if (e.target?.matches?.('input, textarea, select')) return;
    if (R.mode === 'play') {
      if (e.key === 'ArrowRight') goTo(R.i + 1);
      else if (e.key === 'ArrowLeft') goTo(R.i - 1);
      else if (e.key === ' ') togglePlay();
      else return;
    } else {
      if (e.key === ' ' || e.key === 'Enter') reveal();
      else if (e.key === '1') answer(true);
      else if (e.key === '2') answer(false);
      else return;
    }
    e.preventDefault();
  }
  document.addEventListener('keydown', onKey);

  render();
}
