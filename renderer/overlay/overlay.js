const $ = (id) => document.getElementById(id);
let cfg = { overlay: { stepsAhead: 3 }, sound: { volume: 0.7, voice: true, voiceLang: 'it-IT' }, hotkeys: {} };
let lastStepKey = null;
let audio = null;

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function fmtTime(sec) {
  if (sec === null || sec === undefined) return '--:--';
  sec = Math.floor(sec);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

const RES_ICON = { food: '🍖', wood: '🌲', gold: '💰', stone: '🧱' };

function trigLabel(step) {
  if (step.trigger === 'villagers') return `a ${step.value} villager`;
  if (step.trigger === 'time') return `alle ${step.value}`;
  if (RES_ICON[step.trigger]) return `a ${step.value} ${RES_ICON[step.trigger]}`;
  return 'manuale';
}

// Anticipo/ritardo sui tempi previsti della build (entro 5 s: in tempo)
function paceHtml(p) {
  if (!p) return '';
  const d = p.delta;
  if (Math.abs(d) <= 5) return ' <b class="pace ok">⏱ in tempo</b>';
  return ` <b class="pace ${d > 0 ? 'late' : 'early'}">⏱ ${d > 0 ? '+' : '−'}${fmtTime(Math.abs(d))}</b>`;
}

function progressHtml(p) {
  if (!p) return '<div class="prog done">Ultimo step della build</div>';
  if (p.trigger === 'manual') return '<div class="prog"><span class="muted">Prossimo step: manuale (scorciatoia)</span></div>';
  const fmt = (v) => (v === null || v === undefined ? '?' : p.trigger === 'time' ? fmtTime(v) : Math.floor(v));
  const unit = p.trigger === 'villagers' ? ' 👷' : RES_ICON[p.trigger] ? ' ' + RES_ICON[p.trigger] : '';
  const pct = p.pct === null ? 0 : Math.round(p.pct * 100);
  return `<div class="prog">
    <div class="prog-txt"><span>Prossimo step</span><span>${fmt(p.current)} / ${fmt(p.target)}${unit}</span></div>
    <div class="bar ${p.pct === null ? 'unknown' : ''}"><i style="width:${pct}%"></i></div>
  </div>`;
}

function distHtml(s) {
  const parts = [
    ['🍖', s.food],
    ['🌲', s.wood],
    ['💰', s.gold],
    ['🧱', s.stone],
    ['🔨', s.build],
  ].filter(([, v]) => Number(v) > 0);
  return parts.map(([i, v]) => `<span>${i} ${v}</span>`).join('');
}

function shortKey(k) {
  return (k || '').replace('Control', 'Ctrl').replace('Right', '→').replace('Left', '←');
}

// ---------- Suoni (generati, nessun file audio) ----------

function tone(freq, start, dur, type = 'sine') {
  const ctx = audio;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  const vol = Number(cfg.sound.volume ?? 0.7) * 0.35;
  g.gain.setValueAtTime(0.0001, ctx.currentTime + start);
  g.gain.exponentialRampToValueAtTime(vol, ctx.currentTime + start + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
  osc.connect(g).connect(ctx.destination);
  osc.start(ctx.currentTime + start);
  osc.stop(ctx.currentTime + start + dur + 0.05);
}

const patterns = {
  villagers: () => { tone(880, 0, 0.16, 'square'); tone(660, 0.2, 0.22, 'square'); },
  idle: () => { tone(520, 0, 0.1, 'triangle'); tone(520, 0.15, 0.1, 'triangle'); tone(520, 0.3, 0.1, 'triangle'); },
  float: () => { tone(420, 0, 0.35, 'sawtooth'); },
  house: () => { tone(392, 0, 0.14, 'triangle'); tone(523, 0.16, 0.14, 'triangle'); tone(392, 0.32, 0.2, 'triangle'); },
  step: () => { tone(660, 0, 0.12); tone(990, 0.13, 0.25); },
};

let toastTimer;
function showToast(text) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 4000);
}

function playAlert(a) {
  if (a.id === 'match') showToast('🔄 ' + a.text);
  try {
    audio ||= new AudioContext();
    (patterns[a.kind] || patterns.step)();
  } catch (e) {
    console.warn(e);
  }
  if (cfg.sound.voice && a.speech && 'speechSynthesis' in window) {
    const u = new SpeechSynthesisUtterance(a.speech);
    u.lang = cfg.sound.voiceLang || 'it-IT';
    u.volume = Number(cfg.sound.volume ?? 0.7);
    u.rate = 1.1;
    const v = speechSynthesis.getVoices().find((x) => x.lang === u.lang);
    if (v) u.voice = v;
    setTimeout(() => speechSynthesis.speak(u), 450);
  }
}

// ---------- Rendering ----------

// Prestazioni: l'overlay sta sopra il gioco, quindi si tocca il DOM solo se il contenuto cambia davvero.
// Così non si ricalcola il layout a ogni lettura e le animazioni di entrata non ripartono ogni 1,5 s.
function setHtml(el, html) {
  if (el._html === html) return;
  el._html = html;
  el.innerHTML = html;
}
function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

function render(s) {
  const b = s.build;
  setText($('buildName'), b ? b.name : 'Nessuna build attiva');
  setText($('clock'), fmtTime(s.gameTime));

  const r = s.readings || {};
  const stats = [];
  if (r.villagers !== null && r.villagers !== undefined) stats.push(`<span class="stat">👷 ${r.villagers}${b?.villagerGoal ? ' / ' + b.villagerGoal : ''}</span>`);
  if (r.idle !== null && r.idle !== undefined) stats.push(`<span class="stat ${r.idle > 0 ? 'bad' : ''}">💤 ${r.idle}</span>`);
  if (r.pop !== null && r.pop !== undefined && r.popCap) {
    const tight = r.popCap < 200 && r.popCap - r.pop <= Number(cfg.alerts?.housing?.margin ?? 4);
    stats.push(`<span class="stat ${tight ? 'bad' : ''}">🏠 ${r.pop}/${r.popCap}</span>`);
  }
  for (const [k, i] of [['food', '🍖'], ['wood', '🌲'], ['gold', '💰'], ['stone', '🧱']]) {
    if (r[k] !== null && r[k] !== undefined) stats.push(`<span class="stat">${i} ${r[k]}</span>`);
  }
  setHtml($('stats'), stats.join(''));

  const setup = [];
  const rs = cfg.regionsSet || [];
  if (!rs.includes('villagers')) setup.push('villager');
  if (!rs.includes('idle')) setup.push('villager inattivi');
  const warn = setup.length
    ? `<div class="alert setup">Zone non calibrate: ${setup.join(', ')}. Apri HelperAGE → Lettura schermo.</div>`
    : '';
  setHtml(
    $('alerts'),
    warn + (s.alerts || []).map((a) => `<div class="alert ${a.id.startsWith('float') ? 'float' : ''}">${esc(a.text)}</div>`).join('')
  );

  const steps = b?.steps || [];
  const cur = steps[s.stepIndex];
  const curEl = $('current');
  if (cur) {
    curEl.hidden = false;
    setHtml(curEl, `
      <div class="step-label"><span>Step ${s.stepIndex + 1}/${steps.length}${paceHtml(s.pace)}</span><span>${esc(trigLabel(cur))}</span></div>
      <div class="step-text">${esc(cur.text)}</div>
      <div class="dist">${distHtml(cur)}</div>
      ${progressHtml(s.progress)}`);
    const key = (b.id || '') + ':' + s.stepIndex;
    if (lastStepKey !== null && key !== lastStepKey) {
      curEl.classList.remove('flash');
      void curEl.offsetWidth;
      curEl.classList.add('flash');
    }
    lastStepKey = key;
  } else {
    curEl.hidden = !b;
    setHtml(curEl, b ? '<div class="muted">La build non ha step.</div>' : '');
  }

  // Step successivo: sempre visibile, più piccolo, subito sotto quello attuale
  const nx = steps[s.stepIndex + 1];
  const nextEl = $('next');
  nextEl.hidden = !nx;
  if (nx) {
    setHtml(nextEl, `
      <div class="step-label"><span>Poi · step ${s.stepIndex + 2}</span><span>${esc(trigLabel(nx))}</span></div>
      <div class="step-text">${esc(nx.text)}</div>
      <div class="dist">${distHtml(nx)}</div>`);
  }

  // Gli step ancora successivi (il primo è già nel blocco "Poi")
  const ahead = Math.max(0, Number(cfg.overlay.stepsAhead ?? 3) - 1);
  setHtml(
    $('upcoming'),
    steps
      .slice(s.stepIndex + 2, s.stepIndex + 2 + ahead)
      .map((st) => `<li><span class="trig">${esc(trigLabel(st))}</span> — ${esc(st.text)}</li>`)
      .join('')
  );

  const h = cfg.hotkeys || {};
  setText($('foot'), `${shortKey(h.prev)} / ${shortKey(h.next)} step · ${shortKey(h.resetTimer)} nuova partita`);
}

function applyConfig(c) {
  cfg = c;
  document.documentElement.style.setProperty('--bg-alpha', c.overlay.opacity);
  document.documentElement.style.setProperty('--fs', c.overlay.fontSize + 'px');
}

window.api.on('overlay:config', applyConfig);
window.api.on('coach:state', render);
window.api.on('coach:alert', playAlert);
