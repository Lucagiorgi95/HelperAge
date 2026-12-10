// Aggiornamento automatico dalle GitHub Release (vedi "publish" in package.json e .github/workflows/build.yml).
// L'aggiornamento si scarica in background; a download finito compare il pulsante "Riavvia e aggiorna"
// (e, se trovato da un controllo automatico, una finestra di avviso). Se non si riavvia, si installa alla chiusura.
//
// Stato inviato alla finestra con "update:state":
//   { version, status, newVersion, percent, error, reason }
//   status: disabled | idle | checking | latest | downloading | ready | error
//   disabled = questa copia non si aggiorna da sola (sviluppo, o installazione senza installer): reason spiega perché.
const { app, dialog, ipcMain } = require('electron');

const CHECK_EVERY_MS = 4 * 60 * 60 * 1000; // ogni 4 ore

function unsupportedReason() {
  if (!app.isPackaged) return "Gli aggiornamenti funzionano solo nell'app installata (non con npm start).";
  if (process.platform === 'win32' && process.env.PORTABLE_EXECUTABLE_FILE)
    return "Gli aggiornamenti funzionano solo nell'app installata con il setup.";
  if (process.platform === 'linux' && !process.env.APPIMAGE) return "Gli aggiornamenti funzionano solo con l'AppImage.";
  if (process.platform !== 'win32' && process.platform !== 'linux') return 'Aggiornamento automatico non disponibile su questo sistema.';
  return null;
}

function startAutoUpdate(getWindow) {
  const reason = unsupportedReason();
  const state = { version: app.getVersion(), status: reason ? 'disabled' : 'idle', newVersion: null, percent: 0, error: null, reason };
  const push = (patch) => {
    Object.assign(state, patch);
    const win = getWindow();
    if (win && !win.isDestroyed()) win.webContents.send('update:state', state);
  };

  ipcMain.handle('update:get', () => state);

  if (reason) {
    ipcMain.handle('update:check', () => state);
    ipcMain.handle('update:install', () => false);
    return;
  }

  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  let manual = false; // controllo chiesto con il pulsante: niente finestra di avviso, basta la scheda
  let prompted = false;

  autoUpdater.on('checking-for-update', () => push({ status: 'checking', error: null }));
  autoUpdater.on('update-not-available', () => push({ status: 'latest' }));
  autoUpdater.on('update-available', (info) => push({ status: 'downloading', newVersion: info.version, percent: 0 }));
  autoUpdater.on('download-progress', (p) => push({ status: 'downloading', percent: Math.round(p.percent || 0) }));
  autoUpdater.on('error', (e) => {
    console.warn('Aggiornamento non riuscito:', e?.message || e);
    if (state.status !== 'ready') push({ status: 'error', error: String(e?.message || e).split('\n')[0].slice(0, 200) });
  });
  autoUpdater.on('update-downloaded', async (info) => {
    push({ status: 'ready', newVersion: info.version, percent: 100 });
    if (manual || prompted) return;
    prompted = true;
    const win = getWindow();
    const opts = {
      type: 'info',
      title: 'Aggiornamento disponibile',
      message: `HelperAGE ${info.version} è pronto.`,
      detail: 'Riavvia ora per installarlo, oppure verrà installato alla prossima chiusura dell’app.',
      buttons: ['Riavvia ora', 'Più tardi'],
      defaultId: 0,
      cancelId: 1,
    };
    const { response } = win && !win.isDestroyed() ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts);
    if (response === 0) setImmediate(() => autoUpdater.quitAndInstall(true, true));
  });

  const check = () => {
    // già scaricato o in download: non serve ricontrollare
    if (state.status === 'ready' || state.status === 'downloading' || state.status === 'checking') return;
    autoUpdater.checkForUpdates().catch(() => {}); // l'errore arriva comunque con l'evento "error"
  };

  ipcMain.handle('update:check', () => {
    manual = true;
    check();
    return state;
  });
  ipcMain.handle('update:install', () => {
    if (state.status !== 'ready') return false;
    setImmediate(() => autoUpdater.quitAndInstall(true, true));
    return true;
  });

  setTimeout(check, 10000);
  setInterval(() => {
    manual = false;
    check();
  }, CHECK_EVERY_MS).unref?.();
}

module.exports = { startAutoUpdate };
