const { spawn, execFile } = require('child_process');
const fs = require('fs');
const EventEmitter = require('events');

// Dalla riga di comando di un processo Linux (argomenti separati da \0) ricava il nome dell'eseguibile:
// il primo argomento che finisce in .exe (giochi Wine/Proton), altrimenti il nome del programma.
function exeName(cmdline) {
  const args = cmdline.split('\0').filter(Boolean);
  const base = (p) => p.split(/[\\/]/).pop();
  const exe = args.map(base).find((a) => /\.exe$/i.test(a));
  return (exe || base(args[0] || '')).replace(/\.exe$/i, '');
}

// Script PowerShell persistente: ogni 250 ms legge la finestra in primo piano (GetForegroundWindow) e
// stampa il nome del suo processo solo quando cambia. Nessun accesso al gioco, solo il nome dell'eseguibile.
const SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class HelperAgeFg {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
}
"@
$last = $null
while ($true) {
  $h = [HelperAgeFg]::GetForegroundWindow()
  if ($h -ne [IntPtr]::Zero) {
    $procId = 0
    [void][HelperAgeFg]::GetWindowThreadProcessId($h, [ref]$procId)
    $name = ''
    if ($procId -ne 0) { $name = (Get-Process -Id $procId).ProcessName }
    if ($name -ne $last) {
      $last = $name
      [Console]::Out.WriteLine($name)
      [Console]::Out.Flush()
    }
  }
  Start-Sleep -Milliseconds 250
}
`;

const ENCODED = Buffer.from(SCRIPT, 'utf16le').toString('base64');

class ForegroundWatcher extends EventEmitter {
  constructor(getNames) {
    super();
    this.getNames = getNames;
    this.proc = null;
    this.current = ''; // nome del processo in primo piano (senza .exe)
    this.focused = false;
  }

  start() {
    if (process.platform !== 'win32') return this.startLinux();
    if (this.proc) return;
    this.stopped = false;
    const proc = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', ENCODED],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
    );
    this.proc = proc;
    let buf = '';
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (chunk) => {
      buf += chunk;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for (const l of lines) this.setCurrent(l.trim());
    });
    proc.on('exit', () => {
      if (this.proc === proc) this.proc = null;
      // se PowerShell si chiude da solo, riparte
      if (!this.stopped) this.restartTimer = setTimeout(() => this.start(), 2000);
    });
    proc.on('error', () => {});
  }

  // Linux (X11 / XWayland): xdotool dà il PID della finestra attiva, /proc/<pid>/cmdline il suo eseguibile.
  // Con Proton è un processo Wine che ha "RelicCardinal.exe" nella riga di comando.
  // Senza xdotool (o su Wayland puro) non si può sapere: si considera il gioco sempre in primo piano.
  startLinux() {
    if (this.pollTimer || this.fallback) return;
    this.stopped = false;
    const poll = () => {
      execFile('xdotool', ['getactivewindow', 'getwindowpid'], { timeout: 2000 }, (err, out) => {
        if (this.stopped) return;
        if (err && err.code === 'ENOENT') {
          clearInterval(this.pollTimer);
          this.pollTimer = null;
          this.fallback = true;
          this.setFocused(true);
          return;
        }
        const pid = parseInt(out, 10);
        if (err || !pid) return this.setCurrent('');
        fs.readFile(`/proc/${pid}/cmdline`, 'utf8', (e, cmd) => {
          if (this.stopped) return;
          this.setCurrent(e ? '' : exeName(cmd));
        });
      });
    };
    poll();
    this.pollTimer = setInterval(poll, 400);
  }

  stop() {
    this.stopped = true;
    clearInterval(this.pollTimer);
    this.pollTimer = null;
    this.fallback = false;
    clearTimeout(this.restartTimer);
    if (this.proc) {
      this.proc.kill();
      this.proc = null;
    }
    this.current = '';
    this.setFocused(false);
  }

  setCurrent(name) {
    this.current = name.toLowerCase();
    this.refresh();
  }

  // Da richiamare anche quando cambia la lista dei processi nelle impostazioni.
  refresh() {
    const names = this.getNames().map((n) => n.trim().toLowerCase().replace(/\.exe$/, '')).filter(Boolean);
    this.setFocused(!!this.current && names.includes(this.current));
  }

  setFocused(focused) {
    if (focused === this.focused) return;
    this.focused = focused;
    this.emit('change', focused);
  }
}

module.exports = ForegroundWatcher;
