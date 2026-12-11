// Stampa la guida in PDF (docs/Guida-HelperAGE.pdf) con il Chromium di Electron.
// Uso, dalla cartella del progetto:  npx electron docs/guida/stampa.js
// La versione in copertina viene da package.json.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'Guida-HelperAGE.pdf');
const { version } = require('../../package.json');
const FOOTER = `<div style="width:100%;padding:0 16mm;display:flex;justify-content:space-between;font-family:'Segoe UI',sans-serif;font-size:7.5px;color:#8a8f98">
  <span>HelperAGE · Guida all'uso</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`;

app.whenReady().then(async () => {
  try {
    const win = new BrowserWindow({ show: false });
    await win.loadFile(path.join(__dirname, 'guida.html'));
    await win.webContents.executeJavaScript(`(async () => {
      document.querySelectorAll('[data-version]').forEach((e) => (e.textContent = ${JSON.stringify(version)}));
      await document.fonts.ready;
      await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
    })()`);
    const pdf = await win.webContents.printToPDF({
      preferCSSPageSize: true,
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: FOOTER,
      generateDocumentOutline: true,
    });
    fs.writeFileSync(OUT, pdf);
    console.log(`Guida ${version} stampata: ${OUT} (${Math.round(pdf.length / 1024)} KB)`);
  } catch (e) {
    console.error('Stampa non riuscita:', e);
    process.exitCode = 1;
  }
  app.quit();
});
