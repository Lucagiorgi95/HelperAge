// Counter Matrix: chi contrasta chi tra le unità terrestri, con le statistiche attuali di AoE4 World
// e le regole di combattimento di AoE4 (combat.js). Filtri per età, civiltà, famiglia e nome;
// composizione nemica → migliori risposte; unità uniche delle due civiltà; matrice a colori → dettaglio dello scontro.
// Usa le globali di app.js (S, $, esc, api, saveSettings, debounce), extras.js (cleanErr), matchups.js (Matchups),
// galaxy.js (ago, myCiv, fmtInt), tierlist.js (flagImg) e combat.js (Combat).

// icons: url → dataURL delle icone ufficiali già scaricate; asked: url già richiesti (niente richieste doppie)
// cell: scontro aperto [tua, nemica]; focus: unità unica aperta ('m:id' tua, 't:id' nemica)
const CM = { data: null, loading: false, cell: null, focus: null, icons: {}, asked: new Set() };

// Icona ufficiale dell'unità (dell'età giusta); finché non è arrivata, le iniziali
function unitIcon(u, cls = '') {
  const src = CM.icons[u.icon];
  return src
    ? `<img class="cm-ico ${cls}" src="${src}" alt="${esc(u.name)}">`
    : `<span class="cm-ico ph ${cls}" aria-label="${esc(u.name)}">${esc(u.name.split(/[\s-]+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase())}</span>`;
}

// Chiede al processo principale le icone che mancano (scaricate una volta, poi da disco), a gruppi:
// le prime dell'elenco (quelle visibili) arrivano subito, senza aspettare tutte le altre
async function ensureIcons(units) {
  const urls = [...new Set(units.map((u) => u.icon).filter((u) => u && !CM.icons[u] && !CM.asked.has(u)))];
  if (!urls.length) return;
  urls.forEach((u) => CM.asked.add(u));
  for (let i = 0; i < urls.length; i += 24) {
    const res = await api.invoke('tier:data', { kind: 'unitIcons', urls: urls.slice(i, i + 24) }).catch(() => ({ icons: {} }));
    Object.assign(CM.icons, blobAll(res.icons));
    if (Object.keys(res.icons || {}).length) cmRender();
  }
}

function cmSettings() {
  S.settings.counter ||= {};
  const c = S.settings.counter;
  c.age ??= 3;
  c.myCiv ??= '';
  c.enemyCiv ??= '';
  c.family ??= '';
  c.q ??= '';
  if (!Array.isArray(c.enemy)) c.enemy = [];
  return c;
}

const civCode = (id) => Matchups.byId[id]?.code || null;
const civName = (id) => Matchups.byId[id]?.name || 'Tutte le civiltà';

async function cmLoad(force = false) {
  if (CM.loading || (!force && isFresh(CM.data))) return;
  CM.loading = true;
  cmRender();
  CM.data = await api.invoke('tier:data', { kind: 'units', force }).catch((e) => ({ error: cleanErr(e) }));
  CM.loading = false;
  cmRender();
}

// ---------------------------------------------------------------------
// Dati filtrati
// ---------------------------------------------------------------------

function pools() {
  const s = cmSettings();
  const units = CM.data?.units || [];
  const mine = Combat.pool(units, { age: s.age, civ: civCode(s.myCiv) });
  const theirs = Combat.pool(units, { age: s.age, civ: civCode(s.enemyCiv) });
  const q = s.q.trim().toLowerCase();
  const pass = (u) => (!s.family || u.families.includes(s.family)) && (!q || u.name.toLowerCase().includes(q));
  return { mine, theirs, mineF: mine.filter(pass), theirsF: theirs.filter(pass) };
}

// Composizione nemica salvata → unità del pool nemico (le unità non più disponibili si ignorano)
function enemyComp(theirs) {
  return cmSettings()
    .enemy.map((e) => ({ unit: theirs.find((u) => u.id === e.id), count: e.count }))
    .filter((e) => e.unit && e.count > 0);
}

// ---------------------------------------------------------------------
// Pezzi di interfaccia
// ---------------------------------------------------------------------

const VCLASS = { strong: 'v-strong', good: 'v-good', even: 'v-even', bad: 'v-bad', awful: 'v-awful' };
const fmt1 = (v) => (Math.round(v * 10) / 10).toLocaleString('it-IT');
const ratioTxt = (r) => (r >= 10 ? '≥10' : r <= 0.1 ? '≤0,1' : fmt1(r)) + '×';

function famBadge(u) {
  const labels = Object.fromEntries(Combat.FAMILIES);
  return u.families
    .filter((f) => f !== 'unique')
    .map((f) => `<span class="cm-fam f-${f}">${labels[f]}</span>`)
    .join('') + (u.unique ? '<span class="cm-fam f-unique">Unica</span>' : '');
}

// Nomi italiani delle etichette più comuni dei bonus (le altre restano come nei dati)
const TAG_IT = {
  cavalry: 'cavalleria',
  heavy: 'unità pesanti',
  light: 'leggera',
  infantry: 'fanteria',
  melee: 'mischia',
  ranged: 'distanza',
  archer: 'arcieri',
  war: 'da guerra',
  elephant: 'elefanti',
  gunpowder: 'polvere da sparo',
  spearman: 'lancieri',
  crossbowman: 'balestrieri',
  worker: 'lavoratori',
  scout: 'esploratori',
  siege: 'assedio',
};
const tagText = (classes) => classes.map((c) => TAG_IT[c] || c).join(' ');

// Perché un'unità funziona contro un'altra, in una riga: danno per colpo con bonus e armatura, tiro libero, costo
function why(a, b, d) {
  const dmg = [];
  if (d.ab.bonus.total) dmg.push(`+${d.ab.bonus.total} contro ${d.ab.bonus.hits.map((h) => tagText(h.classes)).join(', ')}`);
  if (d.ab.armor) dmg.push(`−${d.ab.armor} armatura`);
  const parts = [`contro ${b.name}: ${d.ab.hit} danni per colpo${dmg.length ? ` (${dmg.join(', ')})` : ''}`];
  if (d.ba.bonus.total) parts.push(`subisce +${d.ba.bonus.total} di bonus`);
  if (d.approach.a > 0.5) parts.push(`${fmt1(d.approach.a)} s di tiro libero`);
  if (d.approach.b > 0.5) parts.push(`subisce ${fmt1(d.approach.b)} s di tiro libero`);
  parts.push(`costa ${fmtInt(a.cost)} contro ${fmtInt(b.cost)}`);
  return parts.join(' · ');
}

function cmFiltersHtml() {
  const s = cmSettings();
  const civOpts = (sel) =>
    `<option value="">Tutte le civiltà</option>` +
    [...Matchups.CIVS]
      .sort((a, b) => a.name.localeCompare(b.name, 'it'))
      .map((c) => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}</option>`)
      .join('');
  return `<div class="tl-filter"><span class="tl-flabel">Età</span>
      <div class="mx-seg tl-seg">${Combat.AGES.map(([a, l]) => `<button data-age="${a}" class="${a === s.age ? 'on' : ''}" aria-pressed="${a === s.age}">${l}</button>`).join('')}</div></div>
    <label class="inline tl-filter">Tu <select id="cmMyCiv">${civOpts(s.myCiv)}</select></label>
    <label class="inline tl-filter">Nemico <select id="cmEnemyCiv">${civOpts(s.enemyCiv)}</select></label>`;
}

function familyBar() {
  const s = cmSettings();
  return `<div class="filter-chips" role="group" aria-label="Famiglia di unità">
      <button class="filter-chip ${!s.family ? 'on' : ''}" data-family="" aria-pressed="${!s.family}"><span>Tutte</span></button>
      ${Combat.FAMILIES.map(([k, l]) => `<button class="filter-chip ${s.family === k ? 'on' : ''}" data-family="${k}" aria-pressed="${s.family === k}"><span>${l}</span></button>`).join('')}
    </div>
    <input id="cmSearch" class="search cm-search" placeholder="Cerca unità…" value="${esc(s.q)}">`;
}

function sourceHtml() {
  const d = CM.data;
  if (CM.loading && !d?.fetchedAt) return `<span class="mx-src">Caricamento…</span> Scarico le statistiche delle unità da AoE4 World.`;
  if (!d?.fetchedAt) return `<span class="mx-src err">Dati non disponibili</span> ${esc(d?.error || '')}`;
  return `<span class="mx-src data">AoE4 World</span> Statistiche attuali delle unità (data.aoe4world.com${d.version ? `, versione ${esc(d.version)}` : ''}) · aggiornate ${ago(d.fetchedAt)}${CM.loading ? ' · aggiorno…' : ''}
    ${d.error ? '<div class="mx-src-err">Ultimo aggiornamento non riuscito: uso la copia salvata.</div>' : ''}`;
}

// --- composizione nemica e risposte ---
function compHtml(mine, theirs) {
  const s = cmSettings();
  const comp = enemyComp(theirs);
  const used = new Set(comp.map((e) => e.unit.id));
  const addable = theirs.filter((u) => !used.has(u.id));
  const res = comp.length && mine.length ? Combat.counters(comp, mine).slice(0, 8) : [];
  return `<section class="cm-card cm-comp">
      <h3 class="cm-h">Composizione nemica <span class="muted tl-small">${esc(civName(s.enemyCiv))} · ${Combat.AGE_NAME[s.age]}</span></h3>
      <div class="cm-enemy">
        ${
          comp
            .map(
              (e) => `<div class="cm-erow">
          ${unitIcon(e.unit, 'sm')}<span class="grow"><b>${esc(e.unit.name)}</b> ${famBadge(e.unit)}</span>
          <div class="cm-step"><button data-dec="${e.unit.id}" aria-label="Meno">−</button><span>${e.count}</span><button data-inc="${e.unit.id}" aria-label="Più">+</button></div>
          <button class="icon-btn danger" data-rm="${e.unit.id}" title="Togli">✕</button>
        </div>`
            )
            .join('') || '<p class="muted tl-small">Aggiungi le unità che ti stanno affrontando (o clicca l’intestazione di una colonna nella matrice).</p>'
        }
      </div>
      <div class="cm-add">
        <select id="cmAddSel"><option value="">+ Aggiungi unità nemica…</option>${addable.map((u) => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select>
        ${comp.length ? '<button class="btn sm ghost" id="cmClear">Svuota</button>' : ''}
      </div>
    </section>
    <section class="cm-card cm-answers">
      <h3 class="cm-h">Le tue risposte migliori <span class="muted tl-small">${esc(civName(s.myCiv))} · a parità di risorse</span></h3>
      ${
        res.length
          ? res
              .map((r, i) => {
                // spiegazione: lo scontro in cui l'unità rende meglio; sotto, il risultato contro ogni unità nemica
                const top = r.vs.slice().sort((a, b) => b.d.score - a.d.score)[0];
                const each = r.vs.length > 1 ? `<div class="cm-each">${r.vs.map((x) => `<span class="${VCLASS[x.d.verdict.key]}">${esc(x.enemy.name)} ${ratioTxt(x.d.ratio)}</span>`).join('')}</div>` : '';
                return `<div class="cm-ans ${VCLASS[r.verdict.key]}">
              <span class="cm-rank">${i + 1}</span>${unitIcon(r.unit, 'md')}
              <div class="grow">
                <div class="cm-ans-top"><b>${esc(r.unit.name)}</b> ${famBadge(r.unit)}<span class="cm-cost">${fmtInt(r.unit.cost)} ris.</span></div>
                <div class="cm-why">${esc(why(r.unit, top.enemy, top.d))}</div>
                ${each}
              </div>
              <div class="cm-ratio"><b>${ratioTxt(r.ratio)}</b><span>${r.verdict.label}</span></div>
            </div>`;
              })
              .join('')
          : `<p class="muted tl-small">${comp.length ? 'Nessuna unità disponibile con questi filtri.' : 'Le risposte compaiono qui appena aggiungi un’unità nemica.'}</p>`
      }
    </section>`;
}

// --- unità uniche: come rendono contro tutte le unità dell'altra parte (stesso motore della matrice) ---
// Etichette per la media di molti scontri (quelle di Combat.VERDICTS descrivono un solo scontro)
const AVG_LABEL = { strong: 'Molto forte', good: 'Forte', even: 'Nella media', bad: 'Debole', awful: 'Molto debole' };
// medie con due decimali: vicino alle soglie una cifra sola darebbe "1,4× Nella media"
const avgTxt = (r) => r.toFixed(2).replace('.', ',') + '×';
const unitNames = (list) => list.map((x) => x.unit.name).join(', ');

function uniqueRow(u, p, side) {
  // per le unità nemiche il punto di vista è il tuo: con cosa rispondere e cosa non mandare
  const lines =
    side === 'm'
      ? [p.best.length && `<span class="pos">Forte contro</span> ${esc(unitNames(p.best))}`, p.worst.length && `<span class="neg">Soffre</span> ${esc(unitNames(p.worst))}`]
      : [p.worst.length && `<span class="pos">Rispondi con</span> ${esc(unitNames(p.worst))}`, p.best.length && `<span class="neg">Non mandare</span> ${esc(unitNames(p.best))}`];
  const key = `${side}:${u.id}`;
  return `<button class="cm-uq ${VCLASS[p.verdict.key]} ${CM.focus === key ? 'sel' : ''}" data-focus="${key}">
      ${unitIcon(u, 'md')}
      <span class="grow"><b>${esc(u.name)}</b><span class="cm-cost">${fmtInt(u.cost)} ris.</span>
        <span class="cm-uq-lines">${lines.filter(Boolean).join(' · ') || 'Nessuno scontro netto'}</span></span>
      <span class="cm-ratio"><b>${avgTxt(p.ratio)}</b><span>${AVG_LABEL[p.verdict.key]}</span></span>
    </button>`;
}

function uniqueSide(units, opponents, side, civId) {
  const who = side === 'm' ? 'Tue' : 'Nemiche';
  if (!civId) return `<div class="cm-uq-col"><h4>${who}</h4><p class="muted tl-small">Scegli la civiltà ${side === 'm' ? 'tua' : 'nemica'} in alto.</p></div>`;
  const rows = units
    .filter((u) => u.unique)
    .map((u) => ({ u, p: Combat.profile(u, opponents) }))
    .filter((x) => x.p)
    .sort((a, b) => b.p.score - a.p.score);
  return `<div class="cm-uq-col"><h4>${who} · ${esc(civName(civId))}</h4>${
    rows.map((x) => uniqueRow(x.u, x.p, side)).join('') || `<p class="muted tl-small">Nessuna unità unica da combattimento in ${Combat.AGE_NAME[cmSettings().age]}.</p>`
  }</div>`;
}

function uniqueHtml(mine, theirs) {
  const s = cmSettings();
  return `<section class="cm-card cm-unique">
      <h3 class="cm-h">Unità uniche <span class="muted tl-small">${Combat.AGE_NAME[s.age]} · in media contro tutte le unità dell’altra parte, a parità di risorse</span></h3>
      <div class="cm-uq-cols">${uniqueSide(mine, theirs, 'm', s.myCiv)}${uniqueSide(theirs, mine, 't', s.enemyCiv)}</div>
    </section>`;
}

// Dettaglio di un'unità unica: profilo dal motore, descrizione di AoE4 World, tutti gli scontri (clic → scontro)
function uniqueDetail(mine, theirs) {
  const [side, id] = String(CM.focus).split(':');
  const u = (side === 'm' ? mine : theirs).find((x) => x.id === id && x.unique);
  if (!u) return null;
  const p = Combat.profile(u, side === 'm' ? theirs : mine);
  if (!p) return null;
  const desc = Combat.describe((CM.data.units || []).find((x) => x.id === u.id)?.description);
  const owners = Matchups.CIVS.filter((c) => u.civs.includes(c.code));
  const li = (a) => a.map((x) => `<li>${esc(x)}</li>`).join('');
  // scontri dal tuo punto di vista: la tua unità unica contro ogni nemica, oppure ogni tua unità contro quella nemica
  const rows = side === 'm' ? p.vs.map((x) => ({ other: x.unit, d: x.d, cell: `${u.id}|${x.unit.id}` })) : p.vs.map((x) => ({ other: x.unit, d: Combat.duel(x.unit, u), cell: `${x.unit.id}|${u.id}` })).reverse();
  return `<div class="cm-dhead ${VCLASS[p.verdict.key]}">
      <div class="cm-vs">${unitIcon(u, 'lg')}</div>
      <div class="cm-vs-names"><b>${esc(u.name)}</b> · unità unica ${owners.length ? `di ${owners.map((c) => `${flagImg(c)} ${esc(c.name)}`).join(', ')}` : ''}</div>
      <div class="cm-big">${avgTxt(p.ratio)}</div>
      <div class="cm-verdict">${AVG_LABEL[p.verdict.key]} · in media contro ${p.vs.length} unità ${side === 'm' ? 'nemiche' : 'tue'}</div>
    </div>
    ${unitCard(u)}
    ${desc.summary ? `<p class="cm-desc">${esc(desc.summary)}</p>` : ''}
    ${desc.plus.length ? `<div class="mx-sec do"><h3><span>+</span>Punti di forza</h3><ul>${li(desc.plus)}</ul></div>` : ''}
    ${desc.minus.length ? `<div class="mx-sec avoid"><h3><span>−</span>Punti deboli</h3><ul>${li(desc.minus)}</ul></div>` : ''}
    ${desc.counteredBy.length ? `<div class="mx-sec counters"><h3><span>⚔</span>Counter indicati da AoE4 World</h3><div class="cm-tags">${desc.counteredBy.map((c) => `<span class="mx-tag">${esc(c)}</span>`).join('')}</div></div>` : ''}
    <h4 class="cm-uq-h">${side === 'm' ? `${esc(u.name)} contro le unità nemiche` : `Le tue unità contro ${esc(u.name)}`}</h4>
    <div class="cm-uq-vs">${rows
      .map(
        (r) => `<button class="${VCLASS[r.d.verdict.key]}" data-cell="${r.cell}" title="Apri lo scontro">${unitIcon(r.other, 'sm')}<span class="grow">${esc(r.other.name)}</span><b>${SYMBOL[r.d.verdict.key]}</b><em>${ratioTxt(r.d.ratio)}</em></button>`
      )
      .join('')}</div>
    <p class="muted tl-small">Descrizione e counter da AoE4 World (in inglese). Il valore è la media degli scontri a parità di risorse della matrice, con le statistiche base dell’età scelta.</p>`;
}

// --- matrice ---
// Simboli delle celle: ++ contrasta nettamente, + in vantaggio, = alla pari, − in svantaggio, −− contrastato
const SYMBOL = { strong: '++', good: '+', even: '=', bad: '−', awful: '−−' };

function matrixHtml(rows, cols) {
  if (!rows.length || !cols.length) return '<div class="tl-empty">Nessuna unità con questi filtri.</div>';
  const head = cols
    .map((c) => `<th class="cm-col" scope="col"><button data-colenemy="${c.id}" title="${esc(c.name)} (nemico) · clic: aggiungi alla composizione nemica">${unitIcon(c)}</button></th>`)
    .join('');
  const body = rows
    .map((r) => {
      const cells = cols
        .map((c) => {
          const d = Combat.duel(r, c);
          const sel = CM.cell && CM.cell[0] === r.id && CM.cell[1] === c.id;
          return `<td><button class="cm-cell ${VCLASS[d.verdict.key]} ${sel ? 'sel' : ''}" data-cell="${r.id}|${c.id}" title="${esc(`${r.name} contro ${c.name}: ${d.verdict.label} (${ratioTxt(d.ratio)})`)}"><span>${SYMBOL[d.verdict.key]}</span></button></td>`;
        })
        .join('');
      return `<tr><th class="cm-row" scope="row" title="${esc(r.name)} (tua)">${unitIcon(r)}</th>${cells}</tr>`;
    })
    .join('');
  // la dimensione delle celle viene calcolata dopo il disegno (fitMatrix) perché la matrice stia tutta nello spazio
  return `<div class="cm-mwrap"><table class="cm-matrix" data-rows="${rows.length}" data-cols="${cols.length}">
      <thead><tr><th class="cm-corner" title="Righe: le tue unità · Colonne: le unità nemiche"><span>↓ Tue</span><span>Nemico →</span></th>${head}</tr></thead>
      <tbody>${body}</tbody></table></div>
    <div class="cm-symbols">${Combat.VERDICTS.map(([, k, l]) => `<span class="${VCLASS[k]}"><b>${SYMBOL[k]}</b> ${l}</span>`).join('')}</div>`;
}

// Dimensiona la matrice: se ci sta, celle grandi quanto lo consentono larghezza del riquadro e altezza
// della finestra (matrice intera, senza scorrimento); se non ci sta con celle leggibili (MIN_CELL),
// celle di MIN_CELL e scorrimento dentro il riquadro, con le intestazioni (icone) fisse.
const MIN_CELL = 30;
function fitMatrix() {
  const table = document.querySelector('#tab-counter .cm-matrix');
  if (!table || !table.offsetParent) return;
  const rows = Number(table.dataset.rows);
  const cols = Number(table.dataset.cols);
  const wrap = table.parentElement;
  const width = wrap.parentElement.clientWidth - 24;
  const height = window.innerHeight - 150; // spazio per titolo della finestra, legenda e margini
  // lato della cella = spazio disponibile ÷ (unità + intestazione), meno lo spazio tra le celle
  const fitCell = Math.floor(Math.min(width / (cols + 1), height / (rows + 1))) - 2;
  const scroll = fitCell < MIN_CELL;
  const cell = scroll ? MIN_CELL : Math.min(56, fitCell);
  table.style.setProperty('--cell', `${cell}px`);
  wrap.classList.toggle('scroll', scroll);
  wrap.style.maxHeight = scroll ? `${Math.max(320, height)}px` : '';
}

// --- dettaglio dello scontro ---
function sideHtml(a, b, x) {
  return `<div class="cm-side">
    <h4>${esc(a.name)} → ${esc(b.name)}</h4>
    <div class="cm-formula"><span>${x.base}</span>${x.bonus.total ? `<span class="pos">+${x.bonus.total}</span>` : ''}${x.armor ? `<span class="neg">−${x.armor}</span>` : ''}<span>=</span><b>${x.hit}</b><em>danno per colpo${x.burst > 1 ? ` × ${fmt1(x.burst)} colpi` : ''}</em></div>
    ${x.bonus.hits.map((h) => `<div class="muted tl-small">bonus +${h.value} contro ${esc(tagText(h.classes))}</div>`).join('')}
    <div class="cm-kv"><span>DPS</span><b>${fmt1(x.dps)}</b><span>Attacchi per uccidere</span><b>${x.attacks}</b><span>Tempo (1 contro 1)</span><b>${fmt1(x.ttk)} s</b></div>
  </div>`;
}

function unitCard(u) {
  return `<div class="cm-unit">
    <div class="cm-unit-h">${unitIcon(u, 'md')}<span><b>${esc(u.name)}</b> ${famBadge(u)}</span></div>
    <div class="cm-kv"><span>Vita</span><b>${fmtInt(u.hp)}</b><span>Armatura</span><b>${u.armor.melee} / ${u.armor.ranged}</b>
      <span>Costo</span><b>${fmtInt(u.cost)}</b><span>Gittata</span><b>${fmt1(u.weapon.range)}</b>
      <span>Velocità</span><b>${fmt1(u.speed)}</b><span>Età</span><b>${Combat.AGE_NAME[u.age]}</b></div>
  </div>`;
}

function detailHtml(mine, theirs) {
  const uq = CM.focus && uniqueDetail(mine, theirs);
  if (uq) return uq;
  const a = CM.cell && mine.find((u) => u.id === CM.cell[0]);
  const b = CM.cell && theirs.find((u) => u.id === CM.cell[1]);
  if (!a || !b)
    return `<div class="mx-empty"><div class="mx-empty-ico">⚔</div><h3>Scegli uno scontro</h3>
      <p class="muted">Clicca una cella della matrice per vedere danno per colpo, bonus, armature, tempi e risultato a parità di risorse.</p>
      <div class="cm-legend">${Combat.VERDICTS.map(([, k, l]) => `<span class="${VCLASS[k]}"><b>${SYMBOL[k]}</b> ${l}</span>`).join('')}</div></div>`;
  const d = Combat.duel(a, b);
  return `<div class="cm-dhead ${VCLASS[d.verdict.key]}">
      <div class="cm-vs">${unitIcon(a, 'lg')}<span>contro</span>${unitIcon(b, 'lg')}</div><div class="cm-vs-names"><b>${esc(a.name)}</b> contro <b>${esc(b.name)}</b></div>
      <div class="cm-big">${SYMBOL[d.verdict.key]}</div><div class="cm-verdict">${d.verdict.label} · ${ratioTxt(d.ratio)}</div>
    </div>
    <p class="muted tl-small">Due eserciti da ${fmtInt(Combat.ARMY)} risorse: ${fmt1(Combat.ARMY / a.cost)} ${esc(a.name)} contro ${fmt1(Combat.ARMY / b.cost)} ${esc(b.name)}.
      ${d.approach.a > 0.5 ? `Durante l’avvicinamento ${esc(a.name)} tira per ${fmt1(d.approach.a)} s e abbatte circa ${fmt1(d.approach.lostB)} unità.` : ''}
      ${d.approach.b > 0.5 ? `Durante l’avvicinamento ${esc(b.name)} tira per ${fmt1(d.approach.b)} s e abbatte circa ${fmt1(d.approach.lostA)} unità.` : ''}</p>
    ${sideHtml(a, b, d.ab)}
    ${sideHtml(b, a, d.ba)}
    <div class="cm-units">${unitCard(a)}${unitCard(b)}</div>
    <p class="muted tl-small">Scontro frontale con statistiche base dell’età scelta: niente tecnologie del fabbro, abilità, kiting o unità di supporto, che in partita possono ribaltare il risultato.</p>`;
}

// ---------------------------------------------------------------------
// Render ed eventi
// ---------------------------------------------------------------------

function cmRender() {
  if (!S.settings) return;
  $('cmFilters').innerHTML = cmFiltersHtml();
  $('cmSource').innerHTML = `<div class="grow">${sourceHtml()}</div>
    <button class="btn sm" id="cmRefresh" ${CM.loading ? 'disabled' : ''} title="Riscarica le statistiche da AoE4 World (al massimo ogni 10 minuti)">↻ Aggiorna</button>`;
  if (!CM.data?.units) {
    $('cmBody').innerHTML = CM.loading ? '<div class="tl-empty"><div class="tl-spinner"></div>Caricamento delle unità…</div>' : '<div class="tl-empty">Nessun dato da mostrare.</div>';
    return;
  }
  const { mine, theirs, mineF, theirsF } = pools();
  const searchFocused = document.activeElement?.id === 'cmSearch';
  const caret = searchFocused ? document.activeElement.selectionStart : null;
  // con tante colonne il dettaglio va sotto la matrice, così la matrice usa tutta la larghezza
  const wide = theirsF.length > 14;
  $('cmBody').innerHTML = `<div class="cm-top">${compHtml(mine, theirs)}</div>
    ${uniqueHtml(mine, theirs)}
    <div class="cm-tools">${familyBar()}<span class="muted tl-small">${mineF.length} tue unità · ${theirsF.length} nemiche</span></div>
    <div class="cm-grid ${wide ? 'stack' : ''}">
      <div class="cm-card cm-mcard">${matrixHtml(mineF, theirsF)}</div>
      <aside class="mx-plan cm-detail">${detailHtml(mine, theirs)}</aside>
    </div>`;
  fitMatrix();
  ensureIcons([...mineF, ...theirsF, ...enemyComp(theirs).map((e) => e.unit), ...theirs.filter((u) => u.unique), ...mine, ...theirs]);
  if (searchFocused) {
    const el = $('cmSearch');
    el.focus();
    el.setSelectionRange(caret, caret);
  }
}

window.addEventListener('resize', debounce(fitMatrix, 120));

$('tab-counter').addEventListener('click', (e) => {
  const s = cmSettings();
  const b = e.target.closest('button');
  if (!b) return;
  const enemy = s.enemy;
  const find = (id) => enemy.find((x) => x.id === id);
  if (b.dataset.age) s.age = Number(b.dataset.age);
  else if (b.dataset.family !== undefined) s.family = b.dataset.family;
  else if (b.dataset.cell) {
    CM.cell = b.dataset.cell.split('|');
    CM.focus = null;
  } else if (b.dataset.focus) {
    CM.focus = CM.focus === b.dataset.focus ? null : b.dataset.focus;
    CM.cell = null;
  }
  else if (b.dataset.colenemy) {
    const x = find(b.dataset.colenemy);
    if (x) x.count++;
    else enemy.push({ id: b.dataset.colenemy, count: 5 });
  } else if (b.dataset.inc) find(b.dataset.inc).count = Math.min(200, find(b.dataset.inc).count + 1);
  else if (b.dataset.dec) {
    const x = find(b.dataset.dec);
    x.count--;
    if (x.count <= 0) s.enemy = enemy.filter((y) => y !== x);
  } else if (b.dataset.rm) s.enemy = enemy.filter((y) => y.id !== b.dataset.rm);
  else if (b.id === 'cmClear') s.enemy = [];
  else if (b.id === 'cmRefresh') return cmLoad(true);
  else return;
  saveSettings();
  cmRender();
});

$('tab-counter').addEventListener('change', (e) => {
  const s = cmSettings();
  if (e.target.id === 'cmMyCiv') s.myCiv = e.target.value;
  else if (e.target.id === 'cmEnemyCiv') s.enemyCiv = e.target.value;
  else if (e.target.id === 'cmAddSel' && e.target.value) s.enemy.push({ id: e.target.value, count: 5 });
  else return;
  saveSettings();
  cmRender();
});

$('tab-counter').addEventListener(
  'input',
  debounce((e) => {
    if (e.target.id !== 'cmSearch') return;
    cmSettings().q = e.target.value.slice(0, 40);
    saveSettings();
    cmRender();
  }, 200)
);

document.querySelector('.nav button[data-tab="counter"]').addEventListener('click', () => {
  const s = cmSettings();
  // al primo uso: la tua civiltà è quella scelta in Matchup Galaxy
  if (!s.myCiv && !s._init) {
    s.myCiv = myCiv()?.id || '';
    s._init = true;
    saveSettings();
  }
  cmRender();
  cmLoad(); // dalla cache se i dati hanno meno di 24 ore
  requestAnimationFrame(fitMatrix); // la scheda è appena diventata visibile: misure corrette
});
