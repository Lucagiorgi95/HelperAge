const { app, BrowserWindow, ipcMain, globalShortcut, screen, dialog, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const Store = require('./store');
const GameDetector = require('./gameDetector');
const ForegroundWatcher = require('./foregroundWatcher');
const { parseBuilds } = require('../renderer/app/buildFormat');
const Vision = require('./vision');
const ScreenStream = require('./screenStream');
const Coach = require('./coach');
const { Aoe4World } = require('./aoe4world');
const { defaultSettings, defaultBuilds } = require('./defaults');
const { startAutoUpdate } = require('./updater');

let aoe4world;
let store, mainWin, overlayWin, detector, foreground, vision, coach, screenStream;
let streamFailedAt = 0; // se il flusso video non funziona si usa lo screenshot completo e si riprova più tardi
let gameRunning = false;
let gameFocused = false; // il gioco è la finestra in primo piano
let overlayChoice = null; // scelta dell'utente con il tasto: true = mostra, false = nascondi, null = predefinito
let scanning = false;
let lastShot = null; // ultimo screenshot di calibrazione
let lastState = ''; // ultimo stato del coach inviato alle finestre (si reinvia solo se cambia)
const status = { gameRunning: false, gameFocused: false, overlayVisible: false, ocr: 'inattivo', ocrError: null, hotkeyErrors: [] };

const settings = () => store.get('settings');
const preload = path.join(__dirname, 'preload.js');
// icona della finestra (barra delle applicazioni, Alt+Tab); sorgente in build/icon.svg, si rigenera con npm run icons
const appIcon = path.join(__dirname, '..', 'renderer', 'app', 'icon.png');

function getDisplay() {
  const id = settings().displayId;
  return screen.getAllDisplays().find((d) => String(d.id) === String(id)) || screen.getPrimaryDisplay();
}

function listDisplays() {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => ({
    id: String(d.id),
    label: `Schermo ${i + 1} – ${d.size.width}x${d.size.height}${d.id === primary ? ' (principale)' : ''}`,
  }));
}

function activeBuild() {
  return store.get('builds').find((b) => b.id === settings().activeBuildId) || null;
}

function configuredRegions() {
  const out = {};
  for (const [k, r] of Object.entries(settings().regions)) if (r) out[k] = r;
  return out;
}

function send(win, channel, data) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
}

function sendStatus() {
  status.gameRunning = gameRunning;
  status.gameFocused = gameFocused;
  status.overlayOn = overlayWanted();
  status.overlayVisible = !!overlayWin && overlayWin.isVisible();
  send(mainWin, 'status', status);
}

// ---------- Finestre ----------

function createMainWindow() {
  mainWin = new BrowserWindow({
    width: 1240,
    height: 840,
    minWidth: 960,
    minHeight: 620,
    title: 'HelperAGE',
    icon: appIcon,
    backgroundColor: '#0a0c11',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0c0e14', symbolColor: '#d9b45f', height: 34 },
    webPreferences: { preload, contextIsolation: true, nodeIntegration: false },
  });
  mainWin.loadFile(path.join(__dirname, '..', 'renderer', 'app', 'index.html'));
  mainWin.on('closed', () => {
    mainWin = null;
    app.quit();
  });
}

function createOverlay() {
  overlayWin = new BrowserWindow({
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    focusable: false,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  overlayWin.setIgnoreMouseEvents(true); // i click passano al gioco
  overlayWin.loadFile(path.join(__dirname, '..', 'renderer', 'overlay', 'overlay.html'));
  overlayWin.webContents.on('did-finish-load', () => {
    applyOverlaySettings();
    lastState = ''; // finestra appena caricata: le serve lo stato attuale
    coach.emitState();
    // su Linux l'overlay è attivo fin dall'avvio
    updateOverlayVisibility();
  });
}

function applyOverlaySettings() {
  if (!overlayWin) return;
  const s = settings();
  const o = s.overlay;
  const d = getDisplay();
  overlayWin.setBounds({
    x: d.bounds.x + Number(o.x),
    y: d.bounds.y + Number(o.y),
    width: Number(o.width),
    height: Number(o.height),
  });
  overlayWin.setContentProtection(!!o.hideFromCapture);
  send(overlayWin, 'overlay:config', {
    overlay: o,
    sound: s.sound,
    hotkeys: s.hotkeys,
    alerts: { housing: s.alerts.housing }, // per evidenziare la popolazione vicina al limite
    regionsSet: Object.keys(s.regions).filter((k) => s.regions[k]),
  });
}

// L'utente decide con il tasto (o il pulsante nell'app): overlayChoice = true/false ha la precedenza,
// null = comportamento predefinito.
//
// Windows: con il gioco aperto l'overlay è attivo solo mentre la finestra del gioco è in primo piano
//          (se passi al browser si nasconde). Senza gioco resta nascosto, ma il tasto lo mostra per le prove.
// Linux:   l'overlay è sempre attivo (non si può sapere in modo affidabile quale finestra è in primo piano)
//          finché non lo disattivi con il tasto.
const IS_WIN = process.platform === 'win32';

// L'overlay "dovrebbe" essere acceso (prima di considerare la finestra in primo piano)?
function overlayWanted() {
  if (overlayChoice !== null) return overlayChoice;
  if (!IS_WIN) return settings().overlay.autoShow;
  return gameRunning && settings().overlay.autoShow;
}

function overlayShouldShow() {
  if (!overlayWanted()) return false;
  return IS_WIN && gameRunning ? gameFocused : true;
}

// Il coach legge lo schermo e valuta gli avvisi solo quando l'overlay è visibile sul gioco.
function coachActive() {
  return overlayShouldShow();
}

function updateOverlayVisibility() {
  if (!overlayWin) return;
  const show = overlayShouldShow();
  if (show && !overlayWin.isVisible()) {
    overlayWin.showInactive();
    overlayWin.setAlwaysOnTop(true, 'screen-saver');
  } else if (!show && overlayWin.isVisible()) {
    overlayWin.hide();
  }
  coach.setActive(coachActive());
  sendStatus();
}

function newMatchManual() {
  coach.startNewMatch(Date.now(), 'manuale');
  coach.emitState();
}

function toggleOverlay() {
  overlayChoice = !overlayWanted();
  updateOverlayVisibility();
}

// ---------- Scorciatoie globali (registrano tasti, non inviano input al gioco) ----------

function registerShortcuts() {
  globalShortcut.unregisterAll();
  const h = settings().hotkeys;
  const actions = {
    next: () => coach.next(),
    prev: () => coach.prev(),
    toggleOverlay,
    resetTimer: () => newMatchManual(),
  };
  const failed = [];
  for (const [k, fn] of Object.entries(actions)) {
    if (!h[k]) continue;
    try {
      if (!globalShortcut.register(h[k], fn)) failed.push(h[k]);
    } catch {
      failed.push(h[k]);
    }
  }
  status.hotkeyErrors = failed;
  sendStatus();
}

// ---------- Loop di lettura ----------

async function ensureVision() {
  if (status.ocr === 'pronto') return;
  status.ocr = 'caricamento…';
  sendStatus();
  try {
    await vision.init();
    status.ocr = 'pronto';
    status.ocrError = null;
  } catch (e) {
    status.ocr = 'errore';
    status.ocrError = String(e?.message || e);
    throw e;
  } finally {
    sendStatus();
  }
}

async function tick() {
  if (scanning) return;
  scanning = true;
  try {
    // Se il gioco non è in primo piano lo screenshot mostrerebbe un'altra finestra: niente OCR.
    const active = coachActive();
    const values = {};
    const regions = configuredRegions();
    if (active && Object.keys(regions).length) {
      await ensureVision();
      const display = getDisplay();
      let crops = null;
      if (Date.now() - streamFailedAt > 60000) {
        try {
          crops = await screenStream.grab(display, regions);
        } catch (e) {
          streamFailedAt = Date.now();
          screenStream.stop();
          console.warn('Flusso video non disponibile, uso lo screenshot completo:', e.message);
        }
      }
      const res = await vision.readRegions(regions, { display, ocr: settings().ocr, crops });
      Object.assign(values, Vision.readingValues(res));
      status.ocrError = null;
    }
    // gioco non in primo piano: il flusso video si chiude e non consuma nulla
    if (!active) screenStream.stop();
    coach.update(values);
  } catch (e) {
    status.ocrError = String(e?.message || e);
    sendStatus();
  } finally {
    scanning = false;
    setTimeout(tick, Math.max(500, Number(settings().scanIntervalMs) || 1500));
  }
}

// ---------- IPC ----------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function newId() {
  return 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function registerIpc() {
  ipcMain.handle('app:getAll', () => ({
    settings: settings(),
    builds: store.get('builds'),
    displays: listDisplays(),
    status: { ...status, overlayOn: overlayWanted() },
    coach: coach.state(), // lo stato poi arriva con "coach:state" solo quando cambia
  }));

  ipcMain.handle('settings:save', (_e, s) => {
    const prev = settings();
    store.set('settings', s);
    coach.configure(s);
    applyOverlaySettings();
    updateOverlayVisibility();
    if (JSON.stringify(prev.hotkeys) !== JSON.stringify(s.hotkeys)) registerShortcuts();
    foreground?.refresh();
    if (prev.activeBuildId !== s.activeBuildId) coach.setBuild(activeBuild());
    return true;
  });

  ipcMain.handle('builds:save', (_e, builds) => {
    store.set('builds', builds);
    // aggiorna la build attiva senza perdere il progresso della partita
    const b = activeBuild();
    if (b && coach.build?.id === b.id) {
      coach.build = b;
      coach.stepIndex = Math.min(coach.stepIndex, Math.max(0, b.steps.length - 1));
      coach.emitState();
    } else coach.setBuild(b);
    return true;
  });

  ipcMain.handle('builds:import', async () => {
    const r = await dialog.showOpenDialog(mainWin, {
      title: 'Importa build',
      filters: [{ name: 'Build HelperAGE', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    // HelperAGE o aoe4guides.com / RTS Overlay: vedi renderer/app/buildFormat.js
    const list = parseBuilds(fs.readFileSync(r.filePaths[0], 'utf8'));
    const builds = store.get('builds').concat(list.map((b) => ({ ...b, id: newId() })));
    store.set('builds', builds);
    return builds;
  });

  // Dati di AoE4 World per Matchup, Tier List, Counter, Team Builder e Mappe
  ipcMain.handle('tier:data', (_e, { kind, mode = 'rm_solo', rankLevel = '', mapId = 0, ids = [], names = [], urls = [], force = false } = {}) => {
    if (kind === 'matchups') return aoe4world.matchups(String(rankLevel), !!force);
    if (kind === 'civs') return aoe4world.civs(String(mode), String(rankLevel), !!force);
    if (kind === 'history') return aoe4world.history(String(mode), String(rankLevel), !!force);
    if (kind === 'ages') return aoe4world.ages(!!force);
    if (kind === 'units') return aoe4world.units(!!force);
    if (kind === 'maps') return aoe4world.maps(String(mode), String(rankLevel), !!force);
    if (kind === 'mapCivs') return aoe4world.mapCivs(String(mode), String(rankLevel), Number(mapId), !!force);
    if (kind === 'mapCivsMany') return aoe4world.mapCivsMany(String(mode), String(rankLevel), ids, !!force);
    if (kind === 'teams') return aoe4world.teams(!!force);
    if (kind === 'unitIcons') return aoe4world.unitIcons(urls, path.join(app.getPath('userData'), 'unit-icons'));
    if (kind === 'mapImages') return aoe4world.mapImages(names, path.join(app.getPath('userData'), 'map-images'));
    return { error: 'Tipo di dati sconosciuto' };
  });
  ipcMain.handle('clipboard:write', (_e, text) => clipboard.writeText(String(text ?? '').slice(0, 100000)));
  ipcMain.handle('clipboard:read', () => clipboard.readText().slice(0, 100000));

  ipcMain.handle('builds:export', async (_e, ids) => {
    const builds = store.get('builds').filter((b) => !ids || ids.includes(b.id));
    const name = builds.length === 1 ? builds[0].name.replace(/[^\w\- ]+/g, '').trim() || 'build' : 'build-helperage';
    const r = await dialog.showSaveDialog(mainWin, {
      title: 'Esporta build',
      defaultPath: name + '.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (r.canceled || !r.filePath) return false;
    fs.writeFileSync(r.filePath, JSON.stringify(builds.length === 1 ? builds[0] : builds, null, 2));
    return true;
  });

  ipcMain.handle('capture:screenshot', async (_e, delayMs = 0) => {
    if (delayMs > 0 && mainWin) mainWin.minimize();
    await sleep(delayMs);
    try {
      lastShot = await vision.capture(getDisplay());
    } finally {
      if (delayMs > 0 && mainWin) {
        mainWin.restore();
        mainWin.focus();
      }
    }
    const { width, height } = lastShot.getSize();
    return { dataUrl: 'data:image/jpeg;base64,' + lastShot.toJPEG(85).toString('base64'), width, height };
  });

  ipcMain.handle('ocr:test', async (_e, { regions, ocr }) => {
    if (!lastShot) throw new Error('Prima cattura uno screenshot del gioco');
    await ensureVision();
    const clean = {};
    for (const [k, r] of Object.entries(regions)) if (r) clean[k] = r;
    return vision.readRegions(clean, { image: lastShot, ocr, preview: true });
  });

  ipcMain.handle('overlay:toggle', () => {
    toggleOverlay();
    return status;
  });
  ipcMain.handle('coach:next', () => coach.next());
  ipcMain.handle('coach:prev', () => coach.prev());
  ipcMain.handle('coach:reset', () => newMatchManual());
  ipcMain.handle('overlay:testAlert', (_e, kind = 'villagers') => {
    const samples = {
      villagers: { text: 'Produci villager! (test)', speech: 'Fai villager' },
      idle: { text: '2 villager inattivi! (test)', speech: '2 villager fermi' },
      float: { text: 'Troppo cibo non speso (test)', speech: 'Spendi cibo' },
      house: { text: 'Costruisci una casa: popolazione 47/50 (test)', speech: 'Costruisci una casa' },
      step: { text: 'Nuovo step della build (test)', speech: 'Nuovo step della build' },
    };
    send(overlayWin, 'coach:alert', { id: 'test', kind, ...samples[kind] });
  });
}

// ---------- Avvio ----------

app.whenReady().then(() => {
  store = new Store(path.join(app.getPath('userData'), 'helperage.json'), {
    settings: defaultSettings,
    builds: defaultBuilds,
  });
  vision = new Vision(path.join(app.getPath('userData'), 'ocr-cache'));
  const userAgent = `HelperAGE/${app.getVersion()} (AoE4 desktop build coach; Electron)`;
  aoe4world = new Aoe4World(path.join(app.getPath('userData'), 'aoe4world-cache.json'), userAgent);
  // la cache dei matchup aveva un file suo: ora è nella cache comune
  fs.promises.rm(path.join(app.getPath('userData'), 'aoe4world-matchups.json'), { force: true }).catch(() => {});
  screenStream = new ScreenStream(preload);
  coach = new Coach();
  coach.configure(settings());
  coach.setBuild(activeBuild());
  // Il coach ricalcola lo stato a ogni lettura (ogni 1,5 s): si invia alle finestre solo quando cambia davvero
  // (fuori partita quasi mai), invece di ritrasmettere ogni volta la build intera.
  coach.on('state', (s) => {
    const json = JSON.stringify(s);
    if (json === lastState) return;
    lastState = json;
    send(overlayWin, 'coach:state', s);
    send(mainWin, 'coach:state', s);
  });
  // suoni e voce solo quando l'overlay è visibile sopra il gioco
  coach.on('alert', (a) => {
    if (overlayWin && overlayWin.isVisible()) send(overlayWin, 'coach:alert', a);
  });

  registerIpc();
  createMainWindow();
  createOverlay();
  registerShortcuts();

  foreground = new ForegroundWatcher(() => settings().processNames);
  foreground.on('change', (focused) => {
    gameFocused = focused;
    updateOverlayVisibility();
  });

  // con il gioco in primo piano è certamente aperto: niente tasklist a ogni controllo (vedi gameDetector.js)
  detector = new GameDetector(() => settings().processNames, 3000, { skip: () => gameFocused });
  detector.on('change', (running) => {
    gameRunning = running;
    if (IS_WIN) {
      // ogni sessione di gioco riparte dal comportamento predefinito
      overlayChoice = null;
      // controlla la finestra in primo piano solo finché il gioco è aperto
      if (running) foreground.start();
      else foreground.stop();
    }
    if (running) {
      // Senza la regione "villager" non possiamo capire l'inizio partita: partiamo dall'avvio del gioco
      // (si può risincronizzare con la scorciatoia "reset timer").
      if (settings().regions.villagers) coach.resetMatch();
      else coach.restartTimer();
    }
    updateOverlayVisibility();
  });
  detector.start();

  screen.on('display-metrics-changed', applyOverlaySettings);
  tick();
  startAutoUpdate(() => mainWin);
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  detector?.stop();
  foreground?.stop();
  vision?.dispose();
  screenStream?.dispose();
  aoe4world?.flushSync(); // la cache si scrive in ritardo: salva quello che è rimasto in sospeso
});
