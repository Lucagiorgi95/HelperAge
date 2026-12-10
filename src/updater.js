// Aggiornamento automatico dalle GitHub Release (vedi "publish" in package.json e .github/workflows/build.yml).
// L'aggiornamento si scarica in background; a download finito si chiede se riavviare subito,
// altrimenti si installa alla chiusura dell'app.
const { app, dialog } = require('electron');

const CHECK_EVERY_MS = 4 * 60 * 60 * 1000; // ogni 4 ore

function canAutoUpdate() {
  if (!app.isPackaged) return false; // in sviluppo (npm start) non c'è nulla da aggiornare
  if (process.platform === 'win32') return !process.env.PORTABLE_EXECUTABLE_FILE; // la versione portable non si aggiorna
  if (process.platform === 'linux') return !!process.env.APPIMAGE; // solo l'AppImage, non il tar.gz
  return false;
}

function startAutoUpdate(getWindow) {
  if (!canAutoUpdate()) return;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  let prompted = false;
  autoUpdater.on('error', (e) => console.warn('Aggiornamento non riuscito:', e?.message || e));
  autoUpdater.on('update-downloaded', async (info) => {
    if (prompted) return;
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

  const check = () => autoUpdater.checkForUpdates().catch((e) => console.warn('Controllo aggiornamenti fallito:', e?.message || e));
  check();
  setInterval(check, CHECK_EVERY_MS).unref?.();
}

module.exports = { startAutoUpdate };
