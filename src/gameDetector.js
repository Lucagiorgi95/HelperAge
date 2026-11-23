const { execFile } = require('child_process');
const EventEmitter = require('events');

// Controlla la lista dei processi (Windows: tasklist, Linux: ps): nessun accesso al gioco, solo il nome dell'eseguibile.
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
    const names = () => this.getNames().map((n) => n.trim().toLowerCase()).filter(Boolean);
    const opts = { windowsHide: true, maxBuffer: 16 * 1024 * 1024 };

    if (process.platform === 'win32') {
      execFile('tasklist', ['/FO', 'CSV', '/NH'], opts, (err, out) => {
        if (err) return;
        const list = names();
        this.update(
          out.split(/\r?\n/).some((line) => {
            const m = line.match(/^"([^"]+)"/);
            return m && list.includes(m[1].toLowerCase());
          })
        );
      });
      return;
    }

    // Linux: il gioco gira tramite Steam/Proton, quindi "RelicCardinal.exe" compare nella riga di comando
    // di un processo Wine. Si cercano i nomi tra i pezzi della riga di comando (percorsi Unix o Windows).
    execFile('ps', ['-eo', 'args='], opts, (err, out) => {
      if (err) return;
      const list = names();
      this.update(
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
