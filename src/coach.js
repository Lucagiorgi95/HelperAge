// Logica del coach: avanzamento della build e avvisi, a partire dai valori letti dallo schermo.
const EventEmitter = require('events');

const FRESH_MS = 6000; // un valore letto è considerato valido per 6s
// Gli avvisi non cambiano stato per una lettura mancata: si spengono solo se la zona resta illeggibile così a lungo
// (fine partita, menu, HUD coperto)
const HOLD_MS = 15000;
const VILLAGER_TRAIN_S = 20; // tempo di produzione di un villager in AoE4
// Ritardo sullo step successivo: si segnala solo dopo 10 s oltre il tempo previsto (niente allarmi per pochi secondi)
const PACE_GRACE_S = 10;
const RES = ['food', 'wood', 'gold', 'stone'];
// Risorse: due letture di fila sono coerenti se differiscono al massimo di 120 + 5% (i depositi dei villager
// fanno salire il numero a ogni lettura; un errore dell'OCR su una cifra delle centinaia o una cifra persa no)
const RES_TOLERANCE = (a, b) => Math.abs(a - b) <= 120 + 0.05 * Math.max(a, b);
const RES_IT = { food: 'cibo', wood: 'legno', gold: 'oro', stone: 'pietra' };
const POP_MAX = 200; // limite massimo di popolazione: oltre non servono case
const HOUSE_BUILD_S = 30; // circa il tempo per costruire una casa: prima l'avviso delle case non si ripete

function parseTime(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v;
  const p = String(v).trim().split(':').map(Number);
  if (p.some(Number.isNaN)) return null;
  if (p.length === 3) return p[0] * 3600 + p[1] * 60 + p[2];
  if (p.length === 2) return p[0] * 60 + p[1];
  return p[0];
}

class Coach extends EventEmitter {
  constructor() {
    super();
    this.cfg = null;
    this.build = null;
    this.active = false;
    this.resetMatch();
  }

  configure(settings) {
    this.cfg = settings.alerts;
    this.autoReset = settings.autoResetMatch !== false;
  }

  setBuild(build) {
    this.build = build || null;
    this.resetMatch();
    this.emitState();
  }

  resetMatch() {
    this.stepIndex = 0;
    this.reached = {}; // indice dello step → secondo di gioco in cui è stato raggiunto
    this.startTs = null;
    this.vals = {};
    this.raw = {};
    this.seen = {};
    this.lastVill = null;
    this.lastVillIncrease = null;
    this.idleSince = null;
    this.floatSince = {};
    this.alerts = new Map();
    this.holdAutoUntil = 0;
    this.hudLostTs = null;
    this.maxClock = null;
    this.clockResetHits = 0;
    this.hudResetHits = 0;
  }

  restartTimer(now = Date.now()) {
    this.resetMatch();
    this.startTs = now;
    this.emitState(now);
  }

  // Nuova partita rilevata (o richiesta con il pulsante/scorciatoia): build dallo step 1, avvisi azzerati.
  startNewMatch(now, reason) {
    this.resetMatch();
    this.startTs = now;
    this.emit('match', reason);
    this.emit('alert', {
      id: 'match',
      kind: 'step',
      text: 'Nuova partita: build ripartita dallo step 1',
      speech: 'Nuova partita, build ripartita',
    });
  }

  /**
   * Riconosce l'inizio di una nuova partita. Ogni segnale deve ripetersi in 2 letture consecutive,
   * così un singolo errore dell'OCR non azzera la build a metà partita.
   *  - orologio: torna sotto 0:45 dopo essere stato almeno 30 s più avanti;
   *  - HUD: sparito per 15+ s (fine partita, menu) e ricompare con 8 villager o meno.
   */
  detectNewMatch(readings, now) {
    if (!this.autoReset || this.startTs === null) return null;

    const c = readings.clock;
    if (c !== null && c !== undefined && this.maxClock !== null && c < 45 && this.maxClock - c > 30) this.clockResetHits++;
    else if (c !== null && c !== undefined) this.clockResetHits = 0;
    if (this.clockResetHits >= 2) return 'orologio';

    const v = readings.villagers;
    if (v !== null && v !== undefined && v <= 8 && this.hudLostTs && now - this.hudLostTs > 15000) this.hudResetHits++;
    else if (v !== null && v !== undefined) this.hudResetHits = 0;
    if (this.hudResetHits >= 2) return 'hud';

    return null;
  }

  setActive(active, now = Date.now()) {
    if (active === this.active) return;
    this.active = active;
    if (!active) this.alerts.clear();
    this.emitState(now);
  }

  next() {
    const steps = this.build?.steps || [];
    if (this.stepIndex < steps.length - 1) {
      this.stepIndex++;
      this.markReached(this.gameTime(Date.now()));
      this.announceStep();
    }
    this.holdAutoUntil = 0;
    this.emitState();
  }

  prev() {
    if (this.stepIndex > 0) {
      delete this.reached[this.stepIndex];
      this.stepIndex--;
    }
    this.holdAutoUntil = Date.now() + 20000; // evita che l'auto-avanzamento annulli subito il passo indietro
    this.emitState();
  }

  fresh(key, now) {
    return this.seen[key] && now - this.seen[key] < FRESH_MS ? this.vals[key] : null;
  }

  // Il valore è stato letto da poco (anche se l'ultima lettura non è stata accettata)
  recent(key, now) {
    return !!this.seen[key] && now - this.seen[key] < HOLD_MS;
  }

  // Filtro degli errori OCR: un valore si accetta quando la lettura precedente lo conferma.
  // Villager e inattivi cambiano di rado: devono essere letti uguali due volte di fila.
  // Le risorse cambiano a ogni deposito: bastano due letture coerenti (vedi RES_TOLERANCE).
  ingest(readings, now) {
    for (const [k, v] of Object.entries(readings)) {
      if (v === null || v === undefined || Number.isNaN(v)) {
        this.raw[k] = null;
        continue;
      }
      const prev = this.raw[k];
      const confirmed = k === 'clock' || prev === v || (RES.includes(k) && prev !== null && prev !== undefined && RES_TOLERANCE(prev, v));
      if (confirmed) {
        this.vals[k] = v;
        this.seen[k] = now;
      }
      this.raw[k] = v;
    }
  }

  gameTime(now) {
    const c = this.fresh('clock', now);
    if (c !== null) {
      this.startTs = now - c * 1000; // sincronizza il timer interno con l'orologio del gioco
      return c;
    }
    return this.startTs !== null ? Math.max(0, (now - this.startTs) / 1000) : null;
  }

  update(readings, now = Date.now()) {
    const reason = this.detectNewMatch(readings, now);
    if (reason) this.startNewMatch(now, reason);

    this.ingest(readings, now);
    const vill = this.fresh('villagers', now);

    // La prima volta che l'HUD è leggibile fa partire il timer interno; teniamo traccia di quando sparisce.
    if (vill !== null) {
      if (this.startTs === null) this.startTs = now;
      this.hudLostTs = null;
    } else if (this.seen.villagers && !this.hudLostTs) {
      this.hudLostTs = now;
    }

    const clock = this.fresh('clock', now);
    if (clock !== null && (this.maxClock === null || clock > this.maxClock)) this.maxClock = clock;

    const t = this.gameTime(now);

    if (this.build && now >= this.holdAutoUntil) {
      const steps = this.build.steps || [];
      let moved = false;
      while (this.stepIndex < steps.length - 1 && this.triggerMet(steps[this.stepIndex + 1], now, vill, t)) {
        this.stepIndex++;
        this.markReached(t);
        moved = true;
      }
      if (moved) this.announceStep();
    }

    if (this.active && this.cfg) this.evalAlerts(now, vill);
    this.emitState(now, t);
  }

  // Valore attuale osservato sullo schermo per il tipo di condizione di uno step.
  observed(trigger, now, vill, t) {
    if (trigger === 'villagers') return vill;
    if (trigger === 'time') return t;
    if (RES.includes(trigger)) return this.fresh(trigger, now);
    return null;
  }

  target(step) {
    if (step.trigger === 'time') return parseTime(step.value);
    if (step.trigger === 'manual') return null;
    const n = Number(step.value);
    return step.value === '' || Number.isNaN(n) ? null : n;
  }

  triggerMet(step, now, vill, t) {
    const cur = this.observed(step.trigger, now, vill, t);
    const tgt = this.target(step);
    return cur !== null && tgt !== null && cur >= tgt;
  }

  // Avanzamento verso lo step successivo, per la barra nell'overlay.
  progress(now, vill, t) {
    const steps = this.build?.steps || [];
    const next = steps[this.stepIndex + 1];
    if (!next) return null;
    if (next.trigger === 'manual') return { trigger: 'manual' };
    const target = this.target(next);
    const current = this.observed(next.trigger, now, vill, t);
    const cur = steps[this.stepIndex];
    const base = cur && cur.trigger === next.trigger && this.target(cur) !== null ? this.target(cur) : 0;
    let pct = null;
    if (current !== null && target !== null) pct = target > base ? Math.max(0, Math.min(1, (current - base) / (target - base))) : 1;
    return { trigger: next.trigger, current, target, pct };
  }

  markReached(t) {
    if (t !== null && t !== undefined && this.reached[this.stepIndex] === undefined) this.reached[this.stepIndex] = t;
  }

  // Anticipo/ritardo rispetto ai tempi previsti della build (campo "at"), in secondi: positivo = in ritardo.
  // Se il tempo previsto dello step successivo è passato da più di PACE_GRACE_S, il ritardo cresce in diretta;
  // altrimenti vale lo scarto con cui è stato raggiunto lo step attuale. Gli step a tempo non contano:
  // scattano con l'orologio, quindi sono sempre puntuali.
  pace(t) {
    if (t === null || t === undefined) return null;
    const steps = this.build?.steps || [];
    const planned = (s) => (s && s.trigger !== 'time' ? parseTime(s.at || null) : null);
    const nextAt = planned(steps[this.stepIndex + 1]);
    if (nextAt !== null && t > nextAt + PACE_GRACE_S) return { delta: Math.round(t - nextAt), live: true };
    const at = planned(steps[this.stepIndex]);
    const r = this.reached[this.stepIndex];
    if (at !== null && r !== undefined) return { delta: Math.round(r - at), live: false };
    return null;
  }

  announceStep() {
    if (!this.cfg?.stepChange?.enabled) return;
    const s = this.build?.steps?.[this.stepIndex];
    if (!s) return;
    this.emit('alert', { id: 'step', kind: 'step', text: s.text, speech: this.cfg.stepChange.speak ? s.text : null });
  }

  evalAlerts(now, vill) {
    const c = this.cfg;
    // 1) Produzione villager: il conteggio non sale da N secondi
    if (vill !== null) {
      if (this.lastVill === null || vill > this.lastVill) this.lastVillIncrease = now;
      this.lastVill = vill;
    }
    const goal = Number(this.build?.villagerGoal) || 100;
    const stalled = this.lastVillIncrease ? Math.round((now - this.lastVillIncrease) / 1000) : 0;
    // popolazione al limite: produrre è impossibile, parla l'avviso delle case
    const pop = this.fresh('pop', now);
    const cap = this.fresh('popCap', now);
    const capped = pop !== null && cap !== null && cap < POP_MAX && pop >= cap;
    const prodOn =
      c.villagerProduction.enabled &&
      vill !== null &&
      vill < goal &&
      !capped &&
      this.lastVillIncrease !== null &&
      stalled >= c.villagerProduction.seconds;
    // Il conteggio sale solo quando il villager esce dal centro città (~20 s dopo averlo messo in coda):
    // l'avviso non si ripete prima che il villager appena accodato abbia avuto il tempo di uscire.
    const villRepeat = Math.max(c.repeatSeconds || 12, VILLAGER_TRAIN_S + 5) * 1000;
    // lettura mancata per un attimo: l'avviso resta com'è (né spento né ripetuto da capo)
    if (vill !== null || !this.recent('villagers', now)) {
      this.setAlert('villagers', prodOn, `Produci villager! Fermo da ${stalled}s`, 'Fai villager', now, villRepeat);
    }

    // 2) Villager inattivi
    const idle = this.fresh('idle', now);
    if (idle !== null || !this.recent('idle', now)) {
      let idleOn = false;
      if (idle !== null && idle > 0) {
        this.idleSince ??= now;
        idleOn = c.idleVillagers.enabled && now - this.idleSince >= c.idleVillagers.graceSeconds * 1000;
      } else {
        this.idleSince = null;
      }
      this.setAlert('idle', idleOn, `${idle} villager inattivi!`, `${idle} villager fermi`, now);
    }

    // 3) Risorse accumulate e non spese. Non per la risorsa che la build ti fa accumulare: se lo step
    // successivo scatta a "cibo ≥ 800" (per esempio per l'età), il cibo che sale è voluto.
    const fr = c.floatingResources;
    const next = this.build?.steps?.[this.stepIndex + 1];
    const saving = next && RES.includes(next.trigger) ? next.trigger : null;
    for (const r of RES) {
      const v = this.fresh(r, now);
      if (v === null && this.recent(r, now)) continue; // lettura mancata per un attimo: l'attesa non riparte da 0
      let on = false;
      if (fr.enabled && v !== null && v >= fr.threshold && r !== saving) {
        this.floatSince[r] ??= now;
        on = now - this.floatSince[r] >= fr.graceSeconds * 1000;
      } else {
        this.floatSince[r] = null;
      }
      this.setAlert('float-' + r, on, `Troppo ${RES_IT[r]} non speso (${v})`, `Spendi ${RES_IT[r]}`, now);
    }

    // 4) Case: pochi posti liberi prima del limite di popolazione (se il limite non è già il massimo)
    const hs = c.housing;
    if ((pop !== null && cap !== null) || !this.recent('pop', now)) {
      const left = cap - pop;
      const on = !!hs?.enabled && pop !== null && cap !== null && cap < POP_MAX && left <= (Number(hs.margin) || 0);
      const text = left <= 0 ? `Popolazione al limite (${pop}/${cap}): costruisci una casa!` : `Costruisci una casa: popolazione ${pop}/${cap}`;
      const repeat = Math.max(c.repeatSeconds || 12, HOUSE_BUILD_S) * 1000;
      this.setAlert('house', on, text, left <= 0 ? 'Bloccato: costruisci una casa' : 'Costruisci una casa', now, repeat);
    }
  }

  setAlert(id, on, text, speech, now, repeatMs) {
    const a = this.alerts.get(id);
    if (!on) {
      if (a) this.alerts.delete(id);
      return;
    }
    const kind = id.split('-')[0];
    const repeat = repeatMs || (this.cfg.repeatSeconds || 12) * 1000;
    if (!a) {
      this.alerts.set(id, { id, text, last: now });
      this.emit('alert', { id, kind, text, speech });
    } else {
      a.text = text;
      if (now - a.last >= repeat) {
        a.last = now;
        this.emit('alert', { id, kind, text, speech });
      }
    }
  }

  emitState(now = Date.now(), t) {
    this.emit('state', this.state(now, t));
  }

  // Stato attuale per l'overlay e la finestra principale
  state(now = Date.now(), t) {
    if (t === undefined) t = this.gameTime(now);
    const readings = {};
    for (const k of ['villagers', 'idle', 'pop', 'popCap', ...RES]) readings[k] = this.fresh(k, now);
    return {
      active: this.active,
      build: this.build,
      stepIndex: this.stepIndex,
      gameTime: t,
      readings,
      progress: this.progress(now, readings.villagers, t),
      pace: this.pace(t),
      alerts: [...this.alerts.values()].map((a) => ({ id: a.id, text: a.text })),
    };
  }
}

module.exports = Coach;
module.exports.parseTime = parseTime;
