// Genera le icone dell'app da build/icon.svg:  npm run icons
//  - build/icon.png      1024 px  (Linux / AppImage, electron-builder)
//  - build/icon.ico      16…256 px (Windows: eseguibile, installer, collegamenti)
//  - renderer/app/icon.png 256 px (icona della finestra e della barra delle applicazioni)
// Si esegue con Electron (npx electron scripts/make-icons.js): il disegno dell'SVG lo fa Chromium.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const svg = fs.readFileSync(path.join(root, 'build', 'icon.svg'), 'utf8');
const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];

// File .ico con le immagini in formato PNG (supportato da Windows Vista in poi).
function buildIco(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // tipo: icona
  header.writeUInt16LE(pngs.length, 4);
  const entries = [];
  let offset = 6 + 16 * pngs.length;
  for (const { size, data } of pngs) {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0); // 0 = 256
    e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt8(0, 2); // nessuna palette
    e.writeUInt8(0, 3);
    e.writeUInt16LE(1, 4); // piani
    e.writeUInt16LE(32, 6); // bit per pixel
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...pngs.map((p) => p.data)]);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html,<!doctype html><body></body>');
  const render = (size) =>
    win.webContents.executeJavaScript(`new Promise((ok, ko) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = c.height = ${size};
        const g = c.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, 0, 0, ${size}, ${size});
        ok(c.toDataURL('image/png').split(',')[1]);
      };
      img.onerror = () => ko(new Error('SVG non valido'));
      img.src = 'data:image/svg+xml;base64,' + ${JSON.stringify(Buffer.from(svg).toString('base64'))};
    })`).then((b64) => Buffer.from(b64, 'base64'));

  fs.writeFileSync(path.join(root, 'build', 'icon.png'), await render(1024));
  fs.writeFileSync(path.join(root, 'renderer', 'app', 'icon.png'), await render(256));
  const pngs = [];
  for (const size of ICO_SIZES) pngs.push({ size, data: await render(size) });
  fs.writeFileSync(path.join(root, 'build', 'icon.ico'), buildIco(pngs));
  console.log('Icone generate: build/icon.png, build/icon.ico, renderer/app/icon.png');
  app.exit(0);
});
