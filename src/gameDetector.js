const { execFile } = require('child_process');
const EventEmitter = require('events');

// Controlla la lista dei processi (Windows: tasklist, Linux: ps): nessun accesso al gioco, solo il nome dell'eseguibile.
//
// Su Windows tasklist costa: l'elenco completo dei processi richiede circa 300 ms di CPU a ogni controllo. Per questo:
// - si chiede a tasklist solo l'eseguibile cercato (filtro IMAGENAME: circa un terzo del tempo);
// - con skip() vero (il gioco è la finestra in primo piano, quindi è di sicuro aperto) il controllo si salta,
//   ma si fa comunque almeno ogni maxSkipMs: in partita niente processi lanciati ogni 3 secondi.
class GameDetector extends EventEmitter {
  constructor(getNames, intervalMs = 3000, { skip = () => false, maxSkipMs = 30000 } = {}) {
    super();
    this.getNames = getNames;
    this.intervalMs = intervalMs;
    this.skip = skip;
    this.maxSkipMs = maxSkipMs;
    this.running = false;
    this.busy = false;
    this.lastCheck = 0;
  }

  start() {
    this.check();
    this.timer = setInterval(() => this.tick(), this.intervalMs);
  }

  stop() {
    clearInterval(this.timer);
  }

  tick() {
    if (this.running && this.skip() && Date.now() - this.lastCheck < this.maxSkipMs) return;
    this.check();
  }

  check() {
    if (this.busy) return; // controllo precedente ancora in corso
    this.busy = true;
    this.lastCheck = Date.now();
    // running: true/false, oppure null se il controllo non è riuscito (lo stato resta com'è)
    const done = (running) => {
      this.busy = false;
      if (running !== null) this.update(running);
    };
    const list = this.getNames().map((n) => n.trim().toLowerCase()).filter(Boolean);
    const opts = { windowsHide: true, maxBuffer: 16 * 1024 * 1024 };
    if (!list.length) return done(false);

    if (process.platform === 'win32') {
      // un tasklist filtrato per ogni nome (di solito uno solo). Senza corrispondenze tasklist stampa un messaggio
      // (nella lingua di Windows) invece delle righe CSV: si riconoscono solo le righe con il nome esatto.
      let pending = list.length;
      let found = false;
      let failed = false;
      for (const name of list) {
        execFile('tasklist', ['/FI', `IMAGENAME eq ${name}`, '/FO', 'CSV', '/NH'], opts, (err, out) => {
          if (err) failed = true;
          else if (
            out.split(/\r?\n/).some((line) => {
              const m = line.match(/^"([^"]+)"/);
              return m && list.includes(m[1].toLowerCase());
            })
          )
            found = true;
          if (--pending === 0) done(found ? true : failed ? null : false);
        });
      }
      return;
    }

    // Linux: il gioco gira tramite Steam/Proton, quindi "RelicCardinal.exe" compare nella riga di comando
    // di un processo Wine. Si cercano i nomi tra i pezzi della riga di comando (percorsi Unix o Windows).
    execFile('ps', ['-eo', 'args='], opts, (err, out) => {
      if (err) return done(null);
      done(
        out.split('\n').some((line) =>
          line
            .toLowerCase()
            .split(/[\s\\/]+/)
            .some((part) => list.includes(part))
        )
      );
    });
  }

  update(running) {
    if (running !== this.running) {
      this.running = running;
      this.emit('change', running);
    }
  }
}

module.exports = GameDetector;
