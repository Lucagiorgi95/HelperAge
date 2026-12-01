// Cattura dello schermo a flusso continuo (vedi renderer/capture/capture.js).
//
// Prima l'app faceva uno screenshot completo a piena risoluzione a ogni lettura (desktopCapturer.getSources):
// ~200 ms e un blocco del processo principale ogni 1,5 s, che nel gioco si sentiva come micro-scatti.
// Ora un flusso video a 2 fps resta aperto mentre il gioco è in primo piano e si ritagliano solo le zone calibrate.
const { BrowserWindow, desktopCapturer, ipcMain, nativeImage } = require('electron');
const path = require('path');

const FPS = 1; // fotogrammi al secondo del flusso: le letture sono ogni 1,5 s, non serve di più
const TIMEOUT_MS = 4000;

class ScreenStream {
  constructor(preload) {
    this.preload = preload;
    this.win = null;
    this.displayId = null;
    this.ready = null; // Promise del flusso avviato
    this.pending = new Map();
    this.seq = 0;

    ipcMain.handle('capture:ready', (e, r) => {
      if (this.win && e.sender === this.win.webContents) this.onReady?.(r);
    });
    ipcMain.handle('capture:frame', (e, r) => {
      if (!this.win || e.sender !== this.win.webContents) return;
      const p = this.pending.get(r.id);
      if (!p) return;
      this.pending.delete(r.id);
      clearTimeout(p.timer);
      if (r.error) p.reject(new Error(r.error));
      else p.resolve(r.crops);
    });
  }

  createWindow() {
    this.win = new BrowserWindow({
      show: false,
      width: 200,
      height: 200,
      skipTaskbar: true,
      focusable: false,
      webPreferences: {
        preload: this.preload,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false, // la finestra è nascosta ma deve continuare a ricevere fotogrammi
        devTools: false,
      },
    });
    this.win.on('closed', () => {
      this.win = null;
      this.ready = null;
    });
    return this.win.loadFile(path.join(__dirname, '..', 'renderer', 'capture', 'capture.html'));
  }

  // Avvia il flusso per lo schermo indicato (se non è già attivo).
  start(display) {
    if (this.ready && this.displayId === display.id) return this.ready;
    this.displayId = display.id;
    const ready = (this.ready = (async () => {
      if (!this.win) await this.createWindow();
      // anteprima 0×0: serve solo l'id della sorgente, nessuno screenshot
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
      const src = sources.find((s) => s.display_id === String(display.id)) || sources[0];
      if (!src) throw new Error('Nessuno schermo disponibile per la cattura');
      const result = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Il flusso video dello schermo non è partito')), TIMEOUT_MS);
        this.onReady = (r) => {
          clearTimeout(timer);
          this.onReady = null;
          r.ok ? resolve(r) : reject(new Error(r.error));
        };
      });
      this.win.webContents.send('capture:start', {
        sourceId: src.id,
        width: Math.round(display.size.width * display.scaleFactor),
        height: Math.round(display.size.height * display.scaleFactor),
        fps: FPS,
      });
      return result;
    })());
    // solo se è ancora il tentativo in corso: un errore vecchio non deve cancellare un flusso ripartito nel frattempo
    ready.catch(() => {
      if (this.ready === ready) {
        this.ready = null;
        this.displayId = null;
      }
    });
    return ready;
  }

  // Chiude il flusso (gioco non in primo piano): nessun costo finché non serve.
  stop() {
    if (this.win && this.ready) this.win.webContents.send('capture:stop');
    this.ready = null;
    this.displayId = null;
  }

  // Ritaglia le zone dal fotogramma corrente. Restituisce { key: nativeImage }.
  async grab(display, regions) {
    await this.start(display);
    const id = ++this.seq;
    const crops = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Nessun fotogramma dal flusso video'));
      }, TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      this.win.webContents.send('capture:grab', { id, rects: regions });
    });
    const out = {};
    for (const [key, c] of Object.entries(crops)) {
      // canvas restituisce RGBA, nativeImage vuole BGRA
      const buf = Buffer.from(c.rgba.buffer, c.rgba.byteOffset, c.rgba.byteLength);
      const bgra = Buffer.allocUnsafe(buf.length);
      for (let i = 0; i < buf.length; i += 4) {
        bgra[i] = buf[i + 2];
        bgra[i + 1] = buf[i + 1];
        bgra[i + 2] = buf[i];
        bgra[i + 3] = 255;
      }
      out[key] = nativeImage.createFromBitmap(bgra, { width: c.width, height: c.height });
    }
    return out;
  }

  dispose() {
    this.stop();
    if (this.win) this.win.destroy();
    this.win = null;
  }
}

module.exports = ScreenStream;
