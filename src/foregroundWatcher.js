const { spawn } = require('child_process');
const EventEmitter = require('events');

// Usato solo su Windows: su Linux l'overlay resta sempre attivo e si spegne con il tasto (vedi main.js).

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
$lastH = [IntPtr]::Zero
while ($true) {
  $h = [HelperAgeFg]::GetForegroundWindow()
  # il nome del processo si cerca solo quando cambia la finestra in primo piano (Get-Process costa)
  if ($h -ne [IntPtr]::Zero -and $h -ne $lastH) {
    $lastH = $h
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

  stop() {
    this.stopped = true;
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
