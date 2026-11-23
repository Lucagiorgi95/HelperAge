const { execFile } = require('child_process');
const EventEmitter = require('events');

// Controlla la lista dei processi di Windows: nessun accesso al gioco, solo il nome dell'eseguibile.
class GameDetector extends EventEmitter {
  constructor(getNames, intervalMs = 3000) {
    super();
    this.getNames = getNames;
    this.intervalMs = intervalMs;
    this.running = false;
  }

  start() {
    this.check();
    this.timer = setInterval(() => this.check(), this.intervalMs);
  }

  stop() {
    clearInterval(this.timer);
  }

  check() {
    execFile('tasklist', ['/FO', 'CSV', '/NH'], { windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, out) => {
      if (err) return;
      const names = this.getNames().map((n) => n.trim().toLowerCase()).filter(Boolean);
      const running = out.split(/\r?\n/).some((line) => {
        const m = line.match(/^"([^"]+)"/);
        return m && names.includes(m[1].toLowerCase());
      });
      if (running !== this.running) {
        this.running = running;
        this.emit('change', running);
      }
    });
  }
}

module.exports = GameDetector;
