// Lettura dello schermo: screenshot del monitor -> ritaglio delle regioni calibrate -> OCR delle cifre.
// Nessuna lettura della memoria del gioco, nessuna iniezione: solo pixel, come farebbe un occhio umano.
const { desktopCapturer, nativeImage } = require('electron');
const crypto = require('crypto');
// tesseract.js si carica al primo uso dell'OCR (in partita o nel test di lettura), non all'avvio dell'app

const PAD = 12;

function parseValue(key, text) {
  const t = (text || '').replace(/\s+/g, '');
  if (key === 'clock') {
    const m = t.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (!m) return null;
    return m[3] !== undefined ? +m[1] * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2];
  }
  const m = t.match(/\d+/);
  if (!m) return key === 'idle' ? 0 : null; // l'icona villager inattivi non mostra numeri quando sono 0
  return parseInt(m[0], 10);
}

class Vision {
  constructor(cacheDir) {
    this.cacheDir = cacheDir;
    this.worker = null;
    this.initPromise = null;
    this.cache = new Map(); // ultima lettura per zona: { hash dell'immagine elaborata, testo letto }
  }

  init() {
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const { createWorker, PSM } = require('tesseract.js');
        const worker = await createWorker('eng', 1, { cachePath: this.cacheDir });
        await worker.setParameters({
          tessedit_char_whitelist: '0123456789:/',
          tessedit_pageseg_mode: PSM.SINGLE_LINE,
        });
        this.worker = worker;
      })().catch((e) => {
        this.initPromise = null;
        throw e;
      });
    }
    return this.initPromise;
  }

  async capture(display) {
    const size = {
      width: Math.round(display.size.width * display.scaleFactor),
      height: Math.round(display.size.height * display.scaleFactor),
    };
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
    const src = sources.find((s) => s.display_id === String(display.id)) || sources[0];
    if (!src) throw new Error('Nessuno schermo disponibile per la cattura');
    return src.thumbnail;
  }

  // Ingrandisce, binarizza (testo nero su bianco) e aggiunge margine: Tesseract legge molto meglio.
  preprocess(img, threshold, lightText) {
    const s0 = img.getSize();
    const scale = Math.max(2, Math.ceil(64 / Math.max(1, s0.height)));
    const big = img.resize({ width: s0.width * scale, height: s0.height * scale, quality: 'best' });
    const { width, height } = big.getSize();
    const src = big.toBitmap(); // BGRA
    const W = width + PAD * 2;
    const H = height + PAD * 2;
    const out = Buffer.alloc(W * H * 4, 255);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const lum = 0.114 * src[i] + 0.587 * src[i + 1] + 0.299 * src[i + 2];
        const ink = lightText ? lum > threshold : lum < threshold;
        const o = ((y + PAD) * W + (x + PAD)) * 4;
        const c = ink ? 0 : 255;
        out[o] = out[o + 1] = out[o + 2] = c;
        out[o + 3] = 255;
      }
    }
    return nativeImage.createFromBitmap(out, { width: W, height: H });
  }

  /**
   * @param regions {key: {x,y,w,h}} in frazioni dello schermo
   * @param opts {display, image?, ocr: {threshold, lightText}, preview?}
   */
  // opts.crops: ritagli già pronti { key: nativeImage } (flusso video, vedi screenStream.js).
  // Senza crops si usa opts.image o uno screenshot completo (calibrazione, o se il flusso non è disponibile).
  async readRegions(regions, opts) {
    await this.init();
    let shot = null;
    if (!opts.crops) shot = opts.image || (await this.capture(opts.display));
    const result = {};
    for (const [key, r] of Object.entries(regions)) {
      if (!r) continue;
      let crop = opts.crops?.[key];
      if (!crop) {
        shot ||= opts.image || (await this.capture(opts.display));
        const { width: W, height: H } = shot.getSize();
        const rect = {
          x: Math.max(0, Math.round(r.x * W)),
          y: Math.max(0, Math.round(r.y * H)),
          width: Math.max(2, Math.round(r.w * W)),
          height: Math.max(2, Math.round(r.h * H)),
        };
        rect.width = Math.min(rect.width, W - rect.x);
        rect.height = Math.min(rect.height, H - rect.y);
        crop = shot.crop(rect);
      }
      // Se il ritaglio (e le impostazioni) sono identici all'ultima lettura di questa zona, il numero non è
      // cambiato: si riusa il risultato senza ingrandire, binarizzare né fare OCR (la maggior parte delle letture).
      const hash = crypto
        .createHash('sha1')
        .update(crop.toBitmap())
        .update(`${opts.ocr.threshold}|${opts.ocr.lightText ? 1 : 0}`)
        .digest('hex');
      const cached = !opts.preview && this.cache.get(key);
      let raw;
      let proc = null;
      if (cached && cached.hash === hash) raw = cached.raw;
      else {
        proc = this.preprocess(crop, opts.ocr.threshold, opts.ocr.lightText);
        const { data } = await this.worker.recognize(proc.toPNG());
        raw = (data.text || '').trim();
        this.cache.set(key, { hash, raw });
      }
      result[key] = { raw, value: parseValue(key, raw) };
      if (opts.preview) {
        result[key].crop = crop.toDataURL();
        result[key].processed = proc.toDataURL();
      }
    }
    return result;
  }

  async dispose() {
    if (this.worker) await this.worker.terminate();
    this.worker = null;
    this.initPromise = null;
  }
}

module.exports = Vision;
