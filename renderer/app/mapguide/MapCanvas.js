// Mappa interattiva — MapCanvas: disegna la mappa come rombo (quadrato ruotato di 45°) in SVG,
// con l'aspetto di una minimappa di gioco: terreno del bioma con chiazze naturali, contorni organici
// (filtri di distorsione), acqua con profondità, boschi a chiome fitte e risorse disegnate come oggetti.
// Dati in coordinate normalizzate 0..1 nel quadrato NON ruotato: il terreno si disegna nel gruppo ruotato,
// i marker si proiettano con project() e restano dritti.
// (0,0) = vertice in alto, (1,1) = in basso, (0,1) = sinistra, (1,0) = destra.
// Stili dei marker: 'real' (oggetti, predefinito), 'icons' (icone nei cerchi), 'dots' (punti).
// Globale `MapCanvas`. Dipende da MGResources, MGIcons.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./resources'), require('./icons'));
  else root.MapCanvas = factory(root.MGResources, root.MGIcons);
})(typeof self !== 'undefined' ? self : this, function (R, Icons) {
  const VIEW = 640;
  const SIDE = (VIEW / Math.SQRT2) * 0.9;
  const C = VIEW / 2;
  const L = R.LABELS;
  const f1 = (v) => v.toFixed(1);

  // Colori dei biomi: terreno (base, chiazze chiare e scure, sabbia) e chiome dei boschi
  const BIOME = {
    arid: { base: '#a68f5e', light: '#c4ad78', dark: '#86714a', sand: '#d3c08c', canopy: '#4d6a2c', canopyDark: '#2f4419', canopyLight: '#7f9a4a' },
    temperate: { base: '#64803c', light: '#829b4c', dark: '#4b6230', sand: '#c9b98a', canopy: '#2e5a22', canopyDark: '#183416', canopyLight: '#5c8a3c' },
    lush: { base: '#557f35', light: '#6f9d44', dark: '#3d6127', sand: '#c5b886', canopy: '#24541c', canopyDark: '#122e10', canopyLight: '#4f8a34' },
    marsh: { base: '#5d6a3c', light: '#77824a', dark: '#46512e', sand: '#a99f74', canopy: '#34572b', canopyDark: '#1c3318', canopyLight: '#5e8048' },
    coast: { base: '#6f8443', light: '#8e9f57', dark: '#566a34', sand: '#d9c992', canopy: '#2f5d27', canopyDark: '#193616', canopyLight: '#5b8b40' },
  };

  function project(x, y) {
    const lx = (x - 0.5) * SIDE;
    const ly = (y - 0.5) * SIDE;
    return { x: C + (lx - ly) * Math.SQRT1_2, y: C + (lx + ly) * Math.SQRT1_2 };
  }
  const loc = (v) => f1((v - 0.5) * SIDE);
  const len = (v) => f1(v * SIDE);

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const num = (n) => Number(n).toLocaleString('it-IT');

  function hash(s) {
    let h = 2166136261;
    for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return h >>> 0;
  }
  function rand(seed) {
    let s = seed >>> 0 || 1;
    return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  }

  // ---------------- filtri e gradienti ----------------
  function defs(b, seed, sq) {
    return `<defs>
      <filter id="mgPatchL" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency=".011" numOctaves="4" seed="${seed}"/>
        <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  5 0 0 0 -2.55" result="mask"/>
        <feComposite in="SourceGraphic" in2="mask" operator="in"/>
      </filter>
      <filter id="mgPatchD" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency=".017" numOctaves="3" seed="${seed + 7}"/>
        <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 4 0 0 -2.1" result="mask"/>
        <feComposite in="SourceGraphic" in2="mask" operator="in"/>
      </filter>
      <filter id="mgGrain" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency=".75" numOctaves="2" seed="${seed + 3}"/>
        <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .9 -.35"/>
        <feComposite in2="SourceGraphic" operator="in"/>
      </filter>
      <filter id="mgWobble" x="-20%" y="-20%" width="140%" height="140%">
        <feTurbulence type="fractalNoise" baseFrequency=".03" numOctaves="3" seed="${seed + 11}" result="n"/>
        <feDisplacementMap in="SourceGraphic" in2="n" scale="22" xChannelSelector="R" yChannelSelector="G"/>
      </filter>
      <filter id="mgWobbleS" x="-20%" y="-20%" width="140%" height="140%">
        <feTurbulence type="fractalNoise" baseFrequency=".06" numOctaves="2" seed="${seed + 13}" result="n"/>
        <feDisplacementMap in="SourceGraphic" in2="n" scale="9" xChannelSelector="R" yChannelSelector="G"/>
      </filter>
      <filter id="mgCanopy" x="-10%" y="-10%" width="120%" height="120%">
        <feTurbulence type="fractalNoise" baseFrequency=".18" numOctaves="2" seed="${seed + 17}" result="n"/>
        <feDisplacementMap in="SourceGraphic" in2="n" scale="5" xChannelSelector="R" yChannelSelector="G"/>
      </filter>
      <filter id="mgRipple" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency=".09 .03" numOctaves="2" seed="${seed + 19}"/>
        <feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .55 -.28"/>
        <feComposite in2="SourceGraphic" operator="in"/>
      </filter>
      <filter id="mgSoft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3"/></filter>
      <filter id="mgShadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="12" stdDeviation="16" flood-color="#000" flood-opacity=".65"/></filter>
      <filter id="mgObj" x="-40%" y="-40%" width="180%" height="180%"><feDropShadow dx="1" dy="1.6" stdDeviation="1" flood-color="#000" flood-opacity=".55"/></filter>
      <radialGradient id="mgWaterG" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#173f5c"/><stop offset="62%" stop-color="#215a7c"/><stop offset="90%" stop-color="#3a8db0"/><stop offset="100%" stop-color="#6cbbd2"/>
      </radialGradient>
      <radialGradient id="mgMarshG" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#2f5551"/><stop offset="80%" stop-color="#46695a"/><stop offset="100%" stop-color="#5d7a5a" stop-opacity=".6"/>
      </radialGradient>
      <radialGradient id="mgHillG" cx="36%" cy="32%" r="78%">
        <stop offset="0%" stop-color="#fff" stop-opacity=".42"/><stop offset="38%" stop-color="#fff" stop-opacity=".14"/><stop offset="70%" stop-color="#000" stop-opacity=".1"/><stop offset="100%" stop-color="#000" stop-opacity=".38"/>
      </radialGradient>
      <radialGradient id="mgVignette" cx="50%" cy="50%" r="72%">
        <stop offset="58%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity=".6"/>
      </radialGradient>
      <radialGradient id="mgGoldG" cx="35%" cy="30%" r="70%"><stop offset="0%" stop-color="#fff3b0"/><stop offset="45%" stop-color="#e8c23a"/><stop offset="100%" stop-color="#8f6a10"/></radialGradient>
      <radialGradient id="mgStoneG" cx="35%" cy="30%" r="70%"><stop offset="0%" stop-color="#eceef2"/><stop offset="50%" stop-color="#a7abb4"/><stop offset="100%" stop-color="#5b5f68"/></radialGradient>
      <radialGradient id="mgRelicG"><stop offset="0%" stop-color="#fff6d0" stop-opacity=".95"/><stop offset="100%" stop-color="#f4dc9a" stop-opacity="0"/></radialGradient>
      <linearGradient id="mgFrame" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#fff0c4"/><stop offset="35%" stop-color="#d9b45f"/><stop offset="70%" stop-color="#a67c2e"/><stop offset="100%" stop-color="#f4dc9a"/>
      </linearGradient>
      <clipPath id="mgClip"><rect ${sq}/></clipPath>
    </defs>`;
  }

  // ---------------- terreno ----------------
  function ell(t, grow = 0, scale = 1) {
    const rot = t.angle ? ` transform="rotate(${t.angle} ${loc(t.x)} ${loc(t.y)})"` : '';
    return `cx="${loc(t.x)}" cy="${loc(t.y)}" rx="${len(t.rx * scale + grow)}" ry="${len(t.ry * scale + grow)}"${rot}`;
  }
  const pathOf = (pts) => 'M' + pts.map(([x, y]) => `${loc(x)} ${loc(y)}`).join(' L');

  function groundSvg(b, sq, image) {
    return `<rect ${sq} fill="${b.base}"/>
      <rect ${sq} fill="${b.light}" filter="url(#mgPatchL)" opacity=".85"/>
      <rect ${sq} fill="${b.dark}" filter="url(#mgPatchD)" opacity=".75"/>
      ${image ? `<image href="${image}" x="${-SIDE / 2}" y="${-SIDE / 2}" width="${SIDE}" height="${SIDE}" preserveAspectRatio="xMidYMid slice" opacity=".07"/>` : ''}
      <rect ${sq} fill="#000" filter="url(#mgGrain)" opacity=".35"/>`;
  }

  function terrainSvg(terrain, b, sq) {
    const by = (k) => terrain.filter((t) => t.kind === k);
    const hills = by('hill');
    const marsh = by('marsh');
    const seas = by('water');
    const lands = by('land');
    const rivers = by('river');
    const cliffs = by('cliff');
    let s = '';

    // colline: ombreggiatura con luce da nord-ovest e curve di livello leggere
    if (hills.length)
      // ombra portata verso sud-est, rilievo illuminato da nord-ovest, curve di livello
      s += `<g filter="url(#mgWobble)">${hills
        .map(
          (t) => `<ellipse ${ell({ ...t, x: t.x + 0.012, y: t.y + 0.016 }, 0.01)} fill="#000" opacity=".28" filter="url(#mgSoft)"/>
            <ellipse ${ell(t, 0.008)} fill="${b.dark}" opacity=".55"/>
            <ellipse ${ell(t)} fill="${b.light}" opacity=".55"/>
            <ellipse ${ell(t)} fill="url(#mgHillG)"/>
            <ellipse ${ell(t, 0, 0.72)} fill="none" stroke="#fff" stroke-opacity=".22" stroke-width="1.3"/>
            <ellipse ${ell(t, 0, 0.45)} fill="none" stroke="#fff" stroke-opacity=".2" stroke-width="1.1"/>
            <ellipse ${ell(t, 0, 0.2)} fill="#fff" fill-opacity=".12"/>`
        )
        .join('')}</g>`;

    // paludi: acqua bassa verdastra con canneti
    if (marsh.length)
      s += `<g filter="url(#mgWobble)">${marsh.map((t) => `<ellipse ${ell(t, 0.008)} fill="${b.dark}" opacity=".5"/><ellipse ${ell(t)} fill="url(#mgMarshG)"/>`).join('')}
        <g filter="url(#mgRipple)">${marsh.map((t) => `<ellipse ${ell(t, 0, 0.8)} fill="#fff"/>`).join('')}</g></g>`;

    // acqua aperta: riva sabbiosa, poi bassi fondali chiari e profondità scura
    if (seas.length) {
      s += `<g filter="url(#mgWobble)">
        ${seas.map((t) => `<ellipse ${ell(t, 0.024)} fill="${b.sand}"/>`).join('')}
        ${seas.map((t) => `<ellipse ${ell(t, 0.008)} fill="#7cc3d6"/>`).join('')}
        ${seas.map((t) => `<ellipse ${ell(t)} fill="url(#mgWaterG)"/>`).join('')}
        <g filter="url(#mgRipple)" opacity=".7">${seas.map((t) => `<ellipse ${ell(t)} fill="#fff"/>`).join('')}</g>
      </g>`;
    }

    // terre emerse (isole, continente): spiaggia e terreno del bioma con le sue chiazze
    if (lands.length) {
      s += `<clipPath id="mgLandClip">${lands.map((t) => `<ellipse ${ell(t)}/>`).join('')}</clipPath>
        <g filter="url(#mgWobble)">
          ${lands.map((t) => `<ellipse ${ell(t, 0.016)} fill="${b.sand}"/>`).join('')}
          <g clip-path="url(#mgLandClip)">
            <rect ${sq} fill="${b.base}"/>
            <rect ${sq} fill="${b.light}" filter="url(#mgPatchL)" opacity=".85"/>
            <rect ${sq} fill="${b.dark}" filter="url(#mgPatchD)" opacity=".75"/>
          </g>
        </g>`;
    }

    // fiumi: sponde sabbiose, acqua, filone profondo al centro
    if (rivers.length)
      s += `<g filter="url(#mgWobble)">${rivers
        .map((t) => {
          const d = pathOf(t.points);
          return `<path d="${d}" stroke="${b.sand}" stroke-width="${len(t.width + 0.026)}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
            <path d="${d}" stroke="#4e9fbe" stroke-width="${len(t.width + 0.006)}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
            <path d="${d}" stroke="#215a7c" stroke-width="${len(t.width * 0.62)}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;
        })
        .join('')}
        <g filter="url(#mgRipple)" opacity=".6">${rivers.map((t) => `<path d="${pathOf(t.points)}" stroke="#fff" stroke-width="${len(t.width)}" fill="none" stroke-linecap="round"/>`).join('')}</g></g>`;

    // scogliere: ombra portata, roccia, cresta illuminata e detriti
    if (cliffs.length) {
      const rnd = rand(cliffs.length * 977);
      const scree = cliffs
        .flatMap((t) =>
          t.points.map(([x, y]) => {
            const a = rnd() * Math.PI * 2;
            return `<circle cx="${f1((x - 0.5) * SIDE + Math.cos(a) * 9)}" cy="${f1((y - 0.5) * SIDE + Math.sin(a) * 9)}" r="${f1(1 + rnd() * 1.6)}"/>`;
          })
        )
        .join('');
      s += `<g filter="url(#mgWobbleS)">
        ${cliffs.map((t) => `<path d="${pathOf(t.points)}" stroke="#000" stroke-opacity=".4" stroke-width="18" stroke-linecap="round" stroke-linejoin="round" fill="none" transform="translate(4 5)"/>`).join('')}
        ${cliffs.map((t) => `<path d="${pathOf(t.points)}" stroke="#4c4130" stroke-width="13" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`).join('')}
        ${cliffs.map((t) => `<path d="${pathOf(t.points)}" stroke="#7d6d4e" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`).join('')}
        ${cliffs.map((t) => `<path d="${pathOf(t.points)}" stroke="#b5a37a" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" fill="none" transform="translate(-2 -2)"/>`).join('')}
        <g fill="#5b4f3a">${scree}</g>
      </g>`;
    }
    return s;
  }

  // ---------------- risorse: stile realistico ----------------
  function forestsReal(woods, b) {
    // tutte le chiome in pochi gruppi (un solo filtro per strato): ombra, chioma, luce
    const shade = [];
    const crown = [];
    const light = [];
    for (const { r: item, i } of woods) {
      const p = project(item.x, item.y);
      const rnd = rand(i * 7919 + item.count * 31);
      const n = Math.max(6, Math.min(34, Math.round(item.count / 2.6)));
      const spread = 6 + Math.sqrt(item.count) * 2.1;
      const trees = [];
      for (let k = 0; k < n; k++) {
        const a = rnd() * Math.PI * 2;
        const d = Math.sqrt(rnd()) * spread;
        trees.push({ x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d * 0.78, r: 3.6 + rnd() * 3.4 });
      }
      trees.sort((a, c) => a.y - c.y);
      for (const t of trees) {
        shade.push(`<circle cx="${f1(t.x + 1.6)}" cy="${f1(t.y + 2.4)}" r="${f1(t.r + 0.6)}"/>`);
        crown.push(`<circle cx="${f1(t.x)}" cy="${f1(t.y)}" r="${f1(t.r)}"/>`);
        light.push(`<circle cx="${f1(t.x - t.r * 0.32)}" cy="${f1(t.y - t.r * 0.38)}" r="${f1(t.r * 0.42)}"/>`);
      }
    }
    return `<g filter="url(#mgCanopy)"><g fill="#000" opacity=".38">${shade.join('')}</g><g fill="${b.canopyDark}">${crown.join('')}</g>
      <g fill="${b.canopy}" transform="translate(-.6 -.8)">${crown.join('')}</g><g fill="${b.canopyLight}" opacity=".55">${light.join('')}</g></g>`;
  }

  // piccoli oggetti sparsi attorno al punto (pecore, cervi, cespugli…)
  function scatter(p, n, spread, seed) {
    const rnd = rand(seed);
    return Array.from({ length: n }, () => {
      const a = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd()) * spread;
      return { x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d * 0.8, a: rnd() * 360, j: rnd() };
    });
  }

  function realObject(item, i) {
    const p = project(item.x, item.y);
    const seed = i * 131 + 7;
    const cat = R.categoryOf(item);
    if (item.type === 'gold' || item.type === 'stone') {
      const n = item.size === 'small' ? 3 : 7;
      const spread = item.size === 'small' ? 3 : 6;
      const grad = item.type === 'gold' ? 'url(#mgGoldG)' : 'url(#mgStoneG)';
      const edge = item.type === 'gold' ? '#5e430a' : '#3d4048';
      const rocks = scatter(p, n, spread, seed)
        .map((o) => `<rect x="${f1(o.x - 2.6 - o.j)}" y="${f1(o.y - 2.2 - o.j)}" width="${f1(5.2 + o.j * 2)}" height="${f1(4.4 + o.j * 1.6)}" rx="1.6" transform="rotate(${o.a.toFixed(0)} ${f1(o.x)} ${f1(o.y)})" fill="${grad}" stroke="${edge}" stroke-width=".7"/>`)
        .join('');
      return `<ellipse cx="${f1(p.x + 1)}" cy="${f1(p.y + 2)}" rx="${spread + 5}" ry="${spread + 3}" fill="#000" opacity=".22" filter="url(#mgSoft)"/><g filter="url(#mgObj)">${rocks}</g>`;
    }
    if (cat === 'berries') {
      const bushes = scatter(p, Math.min(item.count, 10), 7, seed);
      return `<g filter="url(#mgObj)">${bushes
        .map((o) => `<circle cx="${f1(o.x)}" cy="${f1(o.y)}" r="3.4" fill="#2e5a26" stroke="#1a3315" stroke-width=".6"/><circle cx="${f1(o.x - 1)}" cy="${f1(o.y - 0.6)}" r=".95" fill="#e0476a"/><circle cx="${f1(o.x + 1.1)}" cy="${f1(o.y + 0.7)}" r=".95" fill="#c7385a"/>`)
        .join('')}</g>`;
    }
    if (cat === 'sheep' || cat === 'deer') {
      const sheep = cat === 'sheep';
      const herd = scatter(p, Math.min(item.count, 10), 4 + item.count * 0.9, seed);
      return `<g filter="url(#mgObj)">${herd
        .map(
          (o) => `<g transform="rotate(${o.a.toFixed(0)} ${f1(o.x)} ${f1(o.y)})"><ellipse cx="${f1(o.x)}" cy="${f1(o.y)}" rx="${sheep ? 2.7 : 2.9}" ry="${sheep ? 2 : 1.6}" fill="${sheep ? '#f2efe6' : '#b07a45'}"/><circle cx="${f1(o.x + 2.6)}" cy="${f1(o.y)}" r="${sheep ? 0.9 : 1}" fill="${sheep ? '#3a3a3a' : '#7a512a'}"/></g>`
        )
        .join('')}</g>`;
    }
    if (cat === 'boar') {
      return `<g filter="url(#mgObj)" transform="rotate(${(seed * 37) % 360} ${f1(p.x)} ${f1(p.y)})"><ellipse cx="${f1(p.x)}" cy="${f1(p.y)}" rx="5" ry="3.3" fill="#5a3b26"/><circle cx="${f1(p.x + 4.6)}" cy="${f1(p.y)}" r="2" fill="#4a2f1e"/><path d="M${f1(p.x + 6)} ${f1(p.y + 0.6)}l1.6 1.2" stroke="#f1ece0" stroke-width=".9" stroke-linecap="round"/></g>`;
    }
    if (cat === 'fish') {
      const school = scatter(p, Math.min(item.count, 9), 6 + item.count * 0.5, seed);
      return `<circle cx="${f1(p.x)}" cy="${f1(p.y)}" r="${9 + item.count * 0.6}" fill="#9fdcf0" opacity=".14" filter="url(#mgSoft)"/>${school
        .map((o) => `<ellipse cx="${f1(o.x)}" cy="${f1(o.y)}" rx="2.6" ry="1" fill="#c6eefb" opacity=".85" transform="rotate(${o.a.toFixed(0)} ${f1(o.x)} ${f1(o.y)})"/>`)
        .join('')}`;
    }
    if (cat === 'relic') {
      return `<circle cx="${f1(p.x)}" cy="${f1(p.y)}" r="11" fill="url(#mgRelicG)" opacity=".7"/><g filter="url(#mgObj)">
        <rect x="${f1(p.x - 4)}" y="${f1(p.y - 3)}" width="8" height="6" rx="1" fill="#d9b45f" stroke="#6b4c12" stroke-width=".8"/>
        <path d="M${f1(p.x - 4)} ${f1(p.y - 0.6)}h8M${f1(p.x)} ${f1(p.y - 3)}v6" stroke="#fff3c0" stroke-width=".8"/></g>`;
    }
    if (cat === 'sacred') {
      return `<circle cx="${f1(p.x)}" cy="${f1(p.y)}" r="24" fill="#c58cf0" fill-opacity=".1" stroke="#e7cff8" stroke-opacity=".45" stroke-width="1" stroke-dasharray="3 4"/>
        <g filter="url(#mgObj)"><circle cx="${f1(p.x)}" cy="${f1(p.y)}" r="9" fill="#bdb6a2" stroke="#6f6857" stroke-width="1.2"/>
        <circle cx="${f1(p.x)}" cy="${f1(p.y)}" r="5.5" fill="#d8d0b8" stroke="#8c8470" stroke-width=".8"/>
        <circle cx="${f1(p.x)}" cy="${f1(p.y)}" r="2.2" fill="#c58cf0"/></g>`;
    }
    if (cat === 'trade') {
      return `<g filter="url(#mgObj)">
        <rect x="${f1(p.x - 9)}" y="${f1(p.y - 6)}" width="18" height="12" rx="1.5" fill="#a77b4a" stroke="#4e3516" stroke-width="1"/>
        <path d="M${f1(p.x - 9)} ${f1(p.y - 1)}h18M${f1(p.x - 3)} ${f1(p.y - 6)}v12M${f1(p.x + 3)} ${f1(p.y - 6)}v12" stroke="#6e5028" stroke-width="1"/>
        <path d="M${f1(p.x + 9)} ${f1(p.y - 6)}v-9" stroke="#3b2a12" stroke-width="1.2"/><path d="M${f1(p.x + 9)} ${f1(p.y - 15)}l7 2.5-7 2.5z" fill="#e0a14a"/></g>`;
    }
    return '';
  }

  // ---------------- risorse: icone e punti ----------------
  function iconObject(item, p, cat) {
    const color = Icons.COLORS[cat];
    const small = item.size === 'small';
    const r = small ? 9 : 13;
    let s = `<circle cx="${f1(p.x)}" cy="${f1(p.y)}" r="${r + 4}" fill="${color}" opacity=".22" filter="url(#mgSoft)"/>
      <circle class="mg-pin" cx="${f1(p.x)}" cy="${f1(p.y)}" r="${r}" stroke="${color}"/>${Icons.draw(cat, p.x, p.y, small ? 0.52 : 0.72)}`;
    if (item.type === 'food' && item.count > 1) s += `<text class="mg-count" x="${f1(p.x + r - 2)}" y="${f1(p.y + r + 6)}">×${item.count}</text>`;
    return s;
  }
  const dotObject = (item, p, cat) => `<circle cx="${f1(p.x)}" cy="${f1(p.y)}" r="${item.size === 'small' ? 3.5 : 5.5}" fill="${Icons.COLORS[cat]}" stroke="#0b0d12" stroke-width="1.5"/>`;

  function markerTitle(item) {
    const cat = R.categoryOf(item);
    if (item.type === 'gold' || item.type === 'stone') return L.row[`${item.size}_${item.type}`];
    if (item.type === 'wood') return `Bosco: ${num(item.count)} alberi`;
    if (item.type === 'food') return `${L.cat[cat]} ×${item.count}`;
    return L.one[item.type];
  }

  // Marker: oggetto + area di passaggio del mouse (alone che si accende) + titolo accessibile
  function marker(item, i, style) {
    const p = project(item.x, item.y);
    const cat = R.categoryOf(item);
    const title = esc(markerTitle(item));
    // 'none': solo titolo e alone (usato per i boschi realistici, disegnati tutti insieme a parte)
    const body = style === 'none' ? '' : style === 'real' ? realObject(item, i) : style === 'icons' ? iconObject(item, p, cat) : dotObject(item, p, cat);
    const hit = item.type === 'wood' ? 10 + Math.sqrt(item.count) * 2 : 13;
    return `<g class="mg-marker cat-${cat}" role="img" aria-label="${title}"><title>${title}</title>
      <circle class="mg-hl" cx="${f1(p.x)}" cy="${f1(p.y)}" r="${f1(hit)}" stroke="${Icons.COLORS[cat]}"/>${body}</g>`;
  }

  // ---------------- basi dei giocatori ----------------
  function playerArea(pl) {
    const p = project(pl.x, pl.y);
    const color = R.PLAYER_COLORS[pl.color];
    return `<circle cx="${f1(p.x)}" cy="${f1(p.y)}" r="36" fill="${color}" fill-opacity=".1" stroke="${color}" stroke-opacity=".45" stroke-dasharray="3 5"/>`;
  }

  function playerBase(pl, i, style) {
    const p = project(pl.x, pl.y);
    const color = R.PLAYER_COLORS[pl.color];
    const title = esc(`Giocatore ${i + 1} (squadra ${pl.team})`);
    // case attorno al centro città (solo nello stile realistico)
    const houses =
      style === 'real'
        ? [
            [-17, -9],
            [15, -13],
            [-12, 15],
            [17, 10],
            [2, -20],
          ]
            .map(([dx, dy]) => `<rect x="${f1(p.x + dx - 3)}" y="${f1(p.y + dy - 3)}" width="6" height="6" rx="1" fill="${color}" stroke="#1a1a1a" stroke-width=".8"/>`)
            .join('')
        : '';
    return `<g class="mg-player" role="img" aria-label="${title}"><title>${title}</title>
      <g filter="url(#mgObj)">${houses}
        <rect x="${f1(p.x - 12)}" y="${f1(p.y - 12)}" width="24" height="24" rx="4" fill="${color}" stroke="#fff" stroke-width="2.2"/>
        <rect x="${f1(p.x - 6.5)}" y="${f1(p.y - 6.5)}" width="13" height="13" rx="2" fill="#000" fill-opacity=".22" stroke="#fff" stroke-opacity=".6" stroke-width="1"/>
      </g>
      <circle cx="${f1(p.x + 12)}" cy="${f1(p.y - 12)}" r="7.5" fill="#0d1017" stroke="${color}" stroke-width="1.5"/>
      <text class="mg-pnum" x="${f1(p.x + 12)}" y="${f1(p.y - 8.7)}">${i + 1}</text>
    </g>`;
  }

  // visible: Set di categorie; style: 'real' | 'icons' | 'dots'; image: dataURL dell'immagine ufficiale (facoltativa)
  function render({ data, visible, style = 'real', image = null }) {
    if (style === true) style = 'icons'; // compatibilità con il vecchio iconMode
    if (style === false) style = 'dots';
    const b = BIOME[data.biome] || BIOME.temperate;
    const seed = (hash(data.map) % 900) + 1;
    const half = SIDE / 2;
    const sq = `x="${-half}" y="${-half}" width="${SIDE}" height="${SIDE}" rx="24"`;
    const rot = `transform="translate(${C} ${C}) rotate(45)"`;
    const items = data.resources.map((r, i) => ({ r, i })).filter(({ r }) => visible.has(R.categoryOf(r)));
    const woods = items.filter(({ r }) => r.type === 'wood');
    const others = items.filter(({ r }) => r.type !== 'wood');
    // nello stile realistico i boschi si disegnano tutti insieme (chiome che si fondono), i titoli restano per bosco
    const forests = style === 'real' ? forestsReal(woods, b) : '';
    const woodMarkers = woods.map(({ r, i }) => (style === 'real' ? marker({ ...r }, i, 'none') : marker(r, i, style))).join('');

    // Due SVG sovrapposti, nello stesso ordine di disegno di prima:
    // - sotto (mg-art): il disegno statico con i filtri costosi (rumore frattale, distorsioni, chiome), in un
    //   livello grafico tutto suo: si disegna una volta sola;
    // - sopra (mg-top): marker, basi e cornice. Il passaggio del mouse (alone, ingrandimento) ridisegna solo
    //   questo strato, invece di ricalcolare i filtri del terreno a ogni fotogramma.
    // I filtri e i gradienti sono definiti nello strato sotto e valgono anche per quello sopra (id del documento).
    return `<div class="mg-stack">
    <svg class="mg-svg mg-art" viewBox="0 0 ${VIEW} ${VIEW}" aria-hidden="true">
      ${defs(b, seed, sq)}
      <g ${rot}>
        <rect ${sq} fill="#1d1a12" filter="url(#mgShadow)"/>
        <g clip-path="url(#mgClip)">
          ${groundSvg(b, sq, image)}
          ${terrainSvg(data.terrain || [], b, sq)}
        </g>
      </g>
      ${data.players.map(playerArea).join('')}
      ${forests}
    </svg>
    <svg class="mg-svg mg-top mg-${style}" viewBox="0 0 ${VIEW} ${VIEW}" role="group" aria-label="${esc(`Mappa di ${data.name}, formato ${data.format}`)}">
      ${woodMarkers}
      ${others.map(({ r, i }) => marker(r, i, style)).join('')}
      ${data.players.map((pl, i) => playerBase(pl, i, style)).join('')}
      <g ${rot}>
        <rect ${sq} fill="url(#mgVignette)" pointer-events="none"/>
        <rect ${sq} class="mg-frame-out"/>
        <rect ${sq} class="mg-frame" stroke="url(#mgFrame)"/>
      </g>
      ${['N', 'E', 'S', 'O']
        .map((l, i) => {
          const p = [project(0, 0), project(1, 0), project(1, 1), project(0, 1)][i];
          const dx = [0, 16, 0, -16][i];
          const dy = [-12, 4, 22, 4][i];
          return `<text class="mg-compass" x="${f1(p.x + dx)}" y="${f1(p.y + dy)}">${l}</text>`;
        })
        .join('')}
    </svg>
    </div>`;
  }

  return { VIEW, SIDE, BIOME, project, render };
});
