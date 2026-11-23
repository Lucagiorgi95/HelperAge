const fs = require('fs');
const path = require('path');

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// Unisce i valori salvati sopra i default, così le nuove impostazioni compaiono anche nei file vecchi.
function deepMerge(base, over) {
  if (!isPlainObject(base)) return over === undefined ? base : over;
  const out = { ...base };
  if (isPlainObject(over)) {
    for (const k of Object.keys(over)) out[k] = k in base ? deepMerge(base[k], over[k]) : over[k];
  }
  return out;
}

class Store {
  constructor(file, defaults) {
    this.file = file;
    let saved = {};
    try {
      saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      /* primo avvio */
    }
    this.data = {
      settings: deepMerge(defaults.settings, saved.settings || {}),
      builds: Array.isArray(saved.builds) ? saved.builds : defaults.builds,
    };
    this.save();
  }

  get(key) {
    return this.data[key];
  }

  set(key, value) {
    this.data[key] = value;
    this.save();
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }
}

module.exports = Store;
