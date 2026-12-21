/* Cut Wizard UI: inputs, saving, rendering. Depends on optimizer.js (window.CutOptimizer). */
(function () {
  'use strict';
  const O = window.CutOptimizer;
  const STORE_KEY = 'cutWizard.v1';

  // Presets in inches; converted to mm when metric is selected.
  const PRESETS = {
    board: [
      { name: '2x4 x 8\'', length: 96 }, { name: '2x4 x 10\'', length: 120 },
      { name: '2x4 x 12\'', length: 144 }, { name: '2x4 x 16\'', length: 192 },
      { name: '2x6 x 8\'', length: 96 }, { name: '2x6 x 12\'', length: 144 },
    ],
    sheet: [
      { name: 'Drywall 4x8', length: 96, width: 48 }, { name: 'Drywall 4x12', length: 144, width: 48 },
      { name: 'Plywood 4x8', length: 96, width: 48 },
    ],
    trim: [
      { name: 'Baseboard 8\'', length: 96 }, { name: 'Baseboard 12\'', length: 144 },
      { name: 'Baseboard 16\'', length: 192 }, { name: 'Casing 7\'', length: 84 },
      { name: 'Casing 14\'', length: 168 }, { name: 'Crown 16\'', length: 192 },
    ],
  };
  const TRIM_TYPES = { wall: 'Wall run', door: 'Door (casing)', window: 'Window (casing)' };

  const DEFAULTS = {
    units: 'imperial',
    tab: 'calc',
    board: { kerf: '1/8', trim: '0', minOff: '12', stocks: [], cuts: [] },
    sheet: { kerf: '0', trim: '0', minOff: '6', stocks: [], cuts: [] },
    trim: { kerf: '1/8', trim: '0', minOff: '12', allow: '1', casing: '2 1/4', stocks: [], cuts: [] },
  };

  function newTrim() {
    const t = JSON.parse(JSON.stringify(DEFAULTS.trim));
    t.stocks.push({ name: 'Baseboard 16\'', length: "16'", qty: '', price: '' });
    t.cuts.push({ type: 'wall', label: 'Wall 1', length: '', height: '', qty: '1' });
    return t;
  }

  let state = load();
  state.tab = 'calc'; // every visit opens on the Fraction calculator
  if (state.calc) state.calc.mode = 'keypad';
  // The calculator's own unit: not saved, so it always opens in inches.
  let calcUnits = 'imperial';
  const calcMetric = () => calcUnits !== 'imperial';
  const $ = id => document.getElementById(id);

  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE_KEY));
      if (s && s.board && s.sheet) { if (!s.trim) s.trim = newTrim(); return s; }
    } catch (e) { /* ignore */ }
    const s = JSON.parse(JSON.stringify(DEFAULTS));
    s.board.stocks.push({ name: '2x4 x 8\'', length: "8'", qty: '', price: '' });
    s.board.cuts.push({ label: 'Stud', length: '', qty: '1' });
    s.sheet.stocks.push({ name: 'Drywall 4x8', length: "8'", width: "4'", qty: '', price: '' });
    s.sheet.cuts.push({ label: 'Panel', length: '', width: '', qty: '1', rotate: true });
    s.trim = newTrim();
    return s;
  }
  // Every edit goes through save(), which also refreshes results that are on screen.
  let refreshTimer = null;
  function save() {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => { if (!isCalc() && !isSpace() && !$('results').hidden) runOptimize(true); }, 300);
  }

  const cur = () => state[state.tab];
  const isSheet = () => state.tab === 'sheet';
  const isTrim = () => state.tab === 'trim';
  const isCalc = () => state.tab === 'calc';
  const isSpace = () => state.tab === 'space';
  const fmt = v => O.formatLength(v, state.units);
  const parse = v => O.parseLength(v, state.units);
  // Length string for an inch value in the given units: fractions for imperial, bare numbers for metric.
  const inchesToField = (inch, units) => units === 'imperial' ? O.formatLength(inch, 'imperial')
    : String(units === 'cm' ? Math.round(O.fromInchesTo(inch, units) * 10) / 10 : Math.round(O.fromInchesTo(inch, units)));
  const fromInches = inch => inchesToField(inch, state.units);

  // ---------- Rendering inputs ----------

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  function renderAll() {
    document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === state.tab));
    document.body.classList.toggle('tab-calc', isCalc());
    const shownUnits = isCalc() ? calcUnits : state.units;
    document.querySelectorAll('#unit-toggle button').forEach(b => b.classList.toggle('active', b.dataset.units === shownUnits));
    if (isCalc()) { renderCalc(); return; }
    document.body.classList.toggle('tab-space', isSpace());
    if (isSpace()) { renderSpace(); return; }
    $('set-units').value = state.units;
    $('set-kerf').value = cur().kerf;
    $('set-trim').value = cur().trim;
    $('set-minoff').value = cur().minOff;
    document.body.classList.toggle('tab-trim', isTrim());
    if (isTrim()) { $('set-allow').value = cur().allow; $('set-casing').value = cur().casing; }
    $('unit-hint').textContent = state.units === 'metric'
      ? 'Enter all sizes in millimetres, e.g. 2440.'
      : state.units === 'cm' ? 'Enter all sizes in centimetres, e.g. 244.'
      : 'Enter sizes like 96, 87 1/2, 7\' 3-1/2", or 8\'. A bare number means inches.';
    $('rotate-hint').textContent = isSheet()
      ? 'Untick "Rotate" for pieces whose grain direction matters (e.g. plywood).'
      : isTrim()
        ? 'Wall run: enter the wall length; runs longer than your longest stock are spliced. Door: enter opening width and height (casing for one side; set Qty 2 for both sides). Window: width and height, casing on all 4 sides.'
        : '';
    renderStockTable();
    renderCutTable();
    renderPresets();
  }

  function renderStockTable() {
    const sheet = isSheet();
    let h = '<tr><th>Name</th><th>Length</th>' + (sheet ? '<th>Width</th>' : '') + '<th>Qty</th><th>Price</th><th></th></tr>';
    cur().stocks.forEach((s, i) => {
      h += '<tr>' +
        cell('stocks', i, 'name', s.name) +
        cell('stocks', i, 'length', s.length, true) +
        (sheet ? cell('stocks', i, 'width', s.width, true) : '') +
        cell('stocks', i, 'qty', s.qty, false, 'any') +
        cell('stocks', i, 'price', s.price, false, '$') +
        `<td class="del-cell"><button class="del" data-del="stocks" data-i="${i}" title="Remove">✕</button></td></tr>`;
    });
    $('stock-table').innerHTML = h;
  }

  function renderCutTable() {
    if (isTrim()) return renderTrimTable();
    const sheet = isSheet();
    let h = '<tr><th>Label</th><th>Length</th>' + (sheet ? '<th>Width</th>' : '') + '<th>Qty</th>' +
      (sheet ? '<th>Rotate</th>' : '') + '<th></th></tr>';
    cur().cuts.forEach((c, i) => {
      h += '<tr>' +
        cell('cuts', i, 'label', c.label) +
        cell('cuts', i, 'length', c.length, true) +
        (sheet ? cell('cuts', i, 'width', c.width, true) : '') +
        cell('cuts', i, 'qty', c.qty) +
        (sheet ? `<td data-label="Rotate"><input type="checkbox" data-list="cuts" data-i="${i}" data-f="rotate" ${c.rotate ? 'checked' : ''}></td>` : '') +
        `<td class="del-cell"><button class="del" data-del="cuts" data-i="${i}" title="Remove">✕</button></td></tr>`;
    });
    $('cut-table').innerHTML = h;
  }

  function renderTrimTable() {
    let h = '<tr><th>Type</th><th>Label</th><th>Length / width</th><th>Height</th><th>Qty</th><th></th></tr>';
    cur().cuts.forEach((c, i) => {
      const opts = Object.keys(TRIM_TYPES).map(k => `<option value="${k}" ${c.type === k ? 'selected' : ''}>${TRIM_TYPES[k]}</option>`).join('');
      h += '<tr>' +
        `<td data-label="Type"><select data-list="cuts" data-i="${i}" data-f="type">${opts}</select></td>` +
        cell('cuts', i, 'label', c.label) +
        cell('cuts', i, 'length', c.length, true) +
        (c.type === 'wall' ? '<td data-label=""></td>' : cell('cuts', i, 'height', c.height, true)) +
        cell('cuts', i, 'qty', c.qty) +
        `<td class="del-cell"><button class="del" data-del="cuts" data-i="${i}" title="Remove">✕</button></td></tr>`;
    });
    $('cut-table').innerHTML = h;
  }

  function cell(list, i, f, v, isLen, placeholder) {
    const bad = isLen && v !== '' && v != null && !(parse(v) > 0) ? ' bad' : '';
    const labels = { name: "Name", label: "Label", length: isTrim() && list === "cuts" ? "Length / width" : "Length", width: "Width", height: "Height", qty: "Qty", price: "Price" };
    const mode = (f === "qty" || f === "price") ? " inputmode=\"decimal\"" : "";
    return `<td data-label="${labels[f]}"><input type="text"${mode} class="${bad.trim()}" data-list="${list}" data-i="${i}" data-f="${f}" value="${esc(v)}" placeholder="${placeholder || ''}"></td>`;
  }

  function renderPresets() {
    let h = '<option value="">Add a preset…</option>';
    PRESETS[state.tab].forEach((p, i) => { h += `<option value="${i}">${esc(p.name)}</option>`; });
    $('stock-preset').innerHTML = h;
  }

  // ---------- Fraction calculator ----------

  const CALC_FIELDS = { 'calc-expr': 'expr', 'calc-prec': 'prec', 'conv-dec': 'dec', 'conv-frac': 'frac',
    'conv-met': 'met', 'conv-met-unit': 'metU', 'div-len': 'len', 'div-n': 'n' };
  const CALC_DEFAULTS = { expr: '', prec: '16', dec: '', frac: '', met: '', metU: 'mm', len: '', n: '', mem: null, hist: [],
    mode: 'keypad' };

  function renderCalc() {
    state.calc = Object.assign({}, CALC_DEFAULTS, state.calc);
    Object.keys(CALC_FIELDS).forEach(id => { if ($(id).value !== state.calc[CALC_FIELDS[id]]) $(id).value = state.calc[CALC_FIELDS[id]]; });
    document.body.classList.toggle('calc-keypad', state.calc.mode === 'keypad');
    document.body.classList.toggle('calc-metric', calcMetric());
    $('kp-metric-label').textContent = calcUnits === 'cm' ? 'Centimetres' : 'Millimetres';
    $('calc-expr').placeholder = calcMetric() ? (calcUnits === 'cm' ? '244 - 12.5 * 2' : '2440 - 125 * 2') : '7\' 3-1/2" + 5/8 * 2';
    $('div-len').placeholder = calcMetric() ? (calcUnits === 'cm' ? '244' : '2440') : '96';
    document.querySelectorAll('#calc-mode button').forEach(b => b.classList.toggle('active', b.dataset.mode === state.calc.mode));
    updateCalc();
    renderKeypad();
  }

  // Inches shown in the calculator's metric unit: mm to 0.1, cm to 0.01.
  function metStr(v) {
    if (!isFinite(v)) return 'Error';
    const x = O.fromInchesTo(v, calcUnits), k = calcUnits === 'cm' ? 100 : 10;
    return (Math.round(x * k) / k) + (calcUnits === 'cm' ? ' cm' : ' mm');
  }

  function setCalcUnits(u) {
    if (u === calcUnits) return;
    // Freeze a half-typed number so it keeps its length in the new unit.
    if (kp.entry && !('v' in kp.entry)) { const v = entryValue(kp.entry); kp.entry = isFinite(v) ? { v } : null; }
    calcUnits = u;
    renderAll();
  }

  function updateCalc() {
    const c = state.calc, d = Number(c.prec) || 16;
    const both = v => {
      if (calcMetric()) return esc(metStr(v)) + ` <span class="hint">(${esc(O.formatFraction(v, d, { feet: true }))})</span>`;
      const inch = O.formatFraction(v, d), ftin = O.formatFraction(v, d, { feet: true });
      return esc(inch) + (Math.abs(v) >= 12 && ftin !== inch ? ' &nbsp;=&nbsp; ' + esc(ftin) : '');
    };
    const mark = (id, bad) => $(id).classList.toggle('bad', bad);

    const v = O.evalLengthExpr(c.expr, calcUnits);
    mark('calc-expr', c.expr.trim() !== '' && isNaN(v));
    $('calc-out').innerHTML = isNaN(v) ? '—' : calcMetric() ? both(v)
      : both(v) + ` <span class="hint">(${+v.toFixed(4)}" · ${+(v * 25.4).toFixed(1)} mm)</span>`;

    const dec = Number(c.dec);
    const decOk = c.dec.trim() !== '' && isFinite(dec);
    mark('conv-dec', c.dec.trim() !== '' && !decOk);
    $('conv-dec-out').innerHTML = decOk ? both(dec) : '—';

    const fr = O.evalLengthExpr(c.frac);
    mark('conv-frac', c.frac.trim() !== '' && isNaN(fr));
    $('conv-frac-out').innerHTML = isNaN(fr) ? '—' : `${+fr.toFixed(4)}" <span class="hint">(${+(fr * 25.4).toFixed(1)} mm · ${+(fr * 2.54).toFixed(2)} cm)</span>`;

    const met = Number(c.met);
    const metOk = c.met.trim() !== '' && isFinite(met);
    mark('conv-met', c.met.trim() !== '' && !metOk);
    const metIn = met * (c.metU === 'cm' ? 10 : 1) / 25.4;
    $('conv-met-out').innerHTML = metOk ? both(metIn) + ` <span class="hint">(${+metIn.toFixed(4)}")</span>` : '—';

    const len = O.evalLengthExpr(c.len, calcUnits), n = Number(c.n);
    mark('div-len', c.len.trim() !== '' && !(len > 0));
    mark('div-n', c.n.trim() !== '' && !(Number.isInteger(n) && n >= 1));
    const r = Number.isInteger(n) ? O.divideEvenly(len, n) : null;
    $('div-out').innerHTML = !r ? '' :
      `<div class="calc-result">${n} pieces of ${both(r.piece)}</div>` +
      (r.marks.length ? '<p class="hint">Marks from the start: ' + r.marks.map(m => esc(calcMetric() ? metStr(m) : O.formatFraction(m, d, { feet: true }))).join(', ') + '</p>' : '') +
      '<p class="hint">Saw kerf is not subtracted.</p>';
  }

  Object.keys(CALC_FIELDS).forEach(id => $(id).addEventListener('input', e => {
    state.calc[CALC_FIELDS[id]] = e.target.value; save(); updateCalc(); renderKeypad();
  }));
  document.querySelectorAll('#calc-mode button').forEach(b => b.addEventListener('click', () => {
    state.calc.mode = b.dataset.mode; save(); renderCalc();
  }));

  // ---------- Keypad calculator ----------
  // items: finished numbers and operators, e.g. [7.5, '/']. entry: the number being keyed in,
  // either { neg, w, n, d } (digit strings) or { v } (a recalled value).
  const kp = { items: [], entry: null, shown: null };
  const OPS = { '+': '+', '-': '−', '*': '×', '/': '÷' };
  const HIST_MAX = 20;

  function entryValue(e) {
    if (!e) return NaN;
    if ('v' in e) return e.v;
    if (e.ft === '' && e.w === '' && e.n === '' && e.d === '') return NaN;
    if (calcMetric()) return e.w === '' || e.w === '.' ? NaN : (e.neg ? -1 : 1) * O.toInches(Number(e.w), calcUnits);
    const w = (e.ft === '' ? 0 : Number(e.ft) * 12) + (e.w === '' || e.w === '.' ? 0 : Number(e.w));
    let f = 0;
    if (e.n !== '' || e.d !== '') {
      if (e.n === '' || e.d === '' || Number(e.d) === 0) return NaN;
      f = Number(e.n) / Number(e.d);
    }
    return (e.neg ? -1 : 1) * (w + f);
  }

  // * and / before + and -.
  function evalItems(items) {
    const t = items.slice();
    for (let i = 1; i < t.length; i += 2) {
      if (t[i] === '*' || t[i] === '/') {
        t.splice(i - 1, 3, t[i] === '*' ? t[i - 1] * t[i + 1] : t[i - 1] / t[i + 1]); i -= 2;
      }
    }
    let v = t[0];
    for (let i = 1; i < t.length; i += 2) v = t[i] === '+' ? v + t[i + 1] : v - t[i + 1];
    return v;
  }

  // Inches as whole + stacked fraction, rounded to the chosen precision.
  // feet: values of 12" or more are shown as feet and inches, e.g. 16' 0½".
  function fracHtml(v, feet) {
    if (!isFinite(v)) return 'Error';
    if (calcMetric()) return esc(metStr(v));
    const d = Number(state.calc.prec) || 16;
    const parts = Math.round(Math.abs(v) * d);
    let w = Math.floor(parts / d);
    const f = parts % d, g = f ? gcdInt(f, d) : 1;
    const sign = v < 0 && parts ? '−' : '';
    let ft = '';
    if (feet && w >= 12) { ft = Math.floor(w / 12) + '\' '; w %= 12; }
    const fr = f ? `<span class="fr"><span>${f / g}</span><span>${d / g}</span></span>` : '';
    if (ft && !w && !f) return sign + ft.trim();
    return sign + ft + (w || !f || ft ? w : '') + fr + '"';
  }
  function gcdInt(a, b) { return b ? gcdInt(b, a % b) : a; }

  function entryHtml(e) {
    if ('v' in e) return fracHtml(e.v, true);
    if (calcMetric()) return (e.neg ? '−' : '') + esc(e.w) + (calcUnits === 'cm' ? ' cm' : ' mm');
    const ph = s => s === '' ? '<span class="ph">?</span>' : esc(s);
    const fr = (e.n !== '' || e.d !== '') ? `<span class="fr"><span>${ph(e.n)}</span><span>${ph(e.d)}</span></span>` : '';
    const inch = e.w + fr;
    return (e.neg ? '−' : '') + (e.ft !== '' ? esc(e.ft) + '\' ' : '') + (inch ? esc(e.w) + fr + '"' : '');
  }

  // Inch equivalent under a metric result, e.g. (8' 0-1/2" · 96.5")
  function inchHint(v) {
    const d = Number(state.calc.prec) || 16;
    return esc('(' + O.formatFraction(v, d, { feet: true }) + ' · ' + +v.toFixed(3) + '")');
  }

  const itemsHtml = items => items.map(x => typeof x === 'number' ? fracHtml(x, true) : OPS[x]).join(' ');

  function renderKeypad() {
    if (!state.calc) return;
    const line = $('kp-line');
    let h, dec = '', sub = '';
    if (kp.shown) {
      h = `<span class="dim">${itemsHtml(kp.shown.items)} =</span> <b>${fracHtml(kp.shown.v, true)}</b>`;
      if (isFinite(kp.shown.v) && calcMetric()) sub = inchHint(kp.shown.v);
      else if (isFinite(kp.shown.v)) {
        dec = '(' + +kp.shown.v.toFixed(6) + ')';
        if (Math.abs(kp.shown.v) >= 12) sub = fracHtml(kp.shown.v) + ' ' + dec;
      }
    } else {
      h = `<span class="dim">${itemsHtml(kp.items)}</span> ` + (kp.entry ? `<b>${entryHtml(kp.entry)}</b>` : (kp.items.length ? '' : '<b>0</b>'));
      const ev = entryValue(kp.entry);
      if (isFinite(ev)) dec = calcMetric() ? '' : '(' + +ev.toFixed(6) + ')';
    }
    line.innerHTML = h;
    line.classList.toggle('bad', !!(kp.shown && !isFinite(kp.shown.v)));
    line.scrollLeft = line.scrollWidth;
    $('kp-sub').innerHTML = sub;
    const hist = state.calc.hist || [];
    $('kp-hist').innerHTML = hist.length
      ? hist.map((x, i) => `<li><button data-hist="${i}" title="Use this result"><span class="dim">${itemsHtml(x.items)} =</span> <b>${fracHtml(x.v, true)}</b></button></li>`).join('')
      : '<li class="hint">Finished calculations appear here. Tap one to use its result.</li>';
    $('kp-hist-clear').hidden = !hist.length;
    $('kp-dec').textContent = sub ? '' : dec;
    $('kp-mem').textContent = state.calc.mem != null ? 'M ' + (calcMetric() ? metStr(state.calc.mem) : O.formatFraction(state.calc.mem, Number(state.calc.prec) || 16, { feet: true })) : '';
  }

  // The number the memory keys act on: the entry being typed, else the last result.
  function currentValue() {
    if (kp.entry) return entryValue(kp.entry);
    return kp.shown ? kp.shown.v : NaN;
  }

  function pressKey(k) {
    if (k === 'C') { kp.items = []; kp.entry = null; kp.shown = null; }
    else if (k === 'mc') { state.calc.mem = null; save(); }
    else if (k === 'm+' || k === 'm-') {
      const v = currentValue();
      if (isFinite(v)) { state.calc.mem = (state.calc.mem || 0) + (k === 'm+' ? v : -v); save(); }
    } else if (k === 'mr') {
      if (state.calc.mem == null) return;
      if (kp.shown) { kp.items = []; kp.shown = null; }
      kp.entry = { v: state.calc.mem };
    } else if (k === 'neg') {
      if (kp.shown) { const v = kp.shown.v; kp.shown = null; kp.items = []; if (isFinite(v)) kp.entry = { v: -v }; }
      else if (kp.entry) { if ('v' in kp.entry) kp.entry.v = -kp.entry.v; else kp.entry.neg = !kp.entry.neg; }
      else kp.entry = { neg: true, ft: '', w: '', n: '', d: '' };
    } else if (OPS[k]) {
      if (kp.shown) { if (!isFinite(kp.shown.v)) return; kp.items = [kp.shown.v]; kp.shown = null; }
      else if (kp.entry) {
        const v = entryValue(kp.entry);
        if (!isFinite(v)) return;
        kp.items.push(v); kp.entry = null;
      } else if (kp.items.length && typeof kp.items[kp.items.length - 1] !== 'number') { kp.items.pop(); }
      else if (!kp.items.length) kp.items.push(0);
      kp.items.push(k);
    } else if (calcMetric() && (k === 'ft' || k[0] === 'n' || k[0] === 'd')) {
      return;
    } else if (k === 'ft') {
      // Digits typed so far become feet; the next whole-number digits are inches.
      const e = kp.entry;
      if (!e || 'v' in e || kp.shown || e.ft !== '' || e.w === '' || e.w.includes('.')) return;
      e.ft = e.w; e.w = '';
    } else if (k === '=') {
      if (kp.shown) return;
      if (kp.entry) {
        const v = entryValue(kp.entry);
        if (!isFinite(v)) return;
        kp.items.push(v); kp.entry = null;
      }
      if (typeof kp.items[kp.items.length - 1] !== 'number') kp.items.pop();
      if (!kp.items.length) return;
      kp.shown = { items: kp.items, v: evalItems(kp.items) };
      kp.items = [];
      if (isFinite(kp.shown.v)) {
        state.calc.hist.unshift({ items: kp.shown.items, v: kp.shown.v });
        state.calc.hist.length = Math.min(state.calc.hist.length, HIST_MAX);
        save();
      }
    } else {
      // Digit or backspace for a field: w (whole), n (numerator) or d (denominator).
      const field = k[0], key = k.slice(1);
      if (kp.shown) { kp.shown = null; kp.items = []; }
      if (!kp.entry || 'v' in kp.entry) {
        if (key === 'b') { if (kp.entry) kp.entry = null; renderKeypad(); return; }
        kp.entry = { neg: false, ft: '', w: '', n: '', d: '' };
      }
      const e = kp.entry;
      if (key === 'b' && field === 'w' && e.w === '' && e.ft !== '') { e.w = e.ft; e.ft = ''; } // undo Feet
      else if (key === 'b') e[field] = e[field].slice(0, -1);
      else if (key === '.' && e.w.includes('.')) return;
      else if (e[field].replace('.', '').length < 6) e[field] += key;
    }
    renderKeypad();
  }

  $('calc-keypad').addEventListener('click', e => {
    const b = e.target.closest('button[data-k]');
    if (b) pressKey(b.dataset.k);
    const h = e.target.closest('button[data-hist]');
    if (h) {
      // Recall a past result as the number being entered, like mr.
      const x = state.calc.hist[Number(h.dataset.hist)];
      if (!x) return;
      if (kp.shown) { kp.items = []; kp.shown = null; }
      kp.entry = { v: x.v };
      renderKeypad();
    }
  });
  $('kp-hist-clear').addEventListener('click', () => {
    if (!confirm('Clear the calculation history?')) return;
    state.calc.hist = []; save(); renderKeypad();
  });

  // ---------- Baluster spacing ----------

  const SPACE_DEFAULTS = { width: '1 1/2', maxGap: '4', markAt: 'edge', sections: [{ label: 'Section 1', span: '', qty: '1' }],
    stair: { rise: '7 1/2', run: '10', maxGap: '4 3/8', mode: 'tread', treads: '', perTread: '2', span: '',
      bottom: 'floor', botD: '0', top: 'none', topD: '0', postW: '3 1/2' } };

  function renderSpace() {
    state.space = Object.assign(JSON.parse(JSON.stringify(SPACE_DEFAULTS)), state.space);
    const sp = state.space;
    $('sp-width').value = sp.width; $('sp-gap').value = sp.maxGap; $('sp-mark').value = sp.markAt;
    let h = '<tr><th>Label</th><th>Span between posts</th><th>Qty</th><th></th></tr>';
    sp.sections.forEach((x, i) => {
      h += '<tr>' +
        `<td data-label="Label"><input type="text" data-sp="${i}" data-f="label" value="${esc(x.label)}"></td>` +
        `<td data-label="Span between posts"><input type="text" data-sp="${i}" data-f="span" value="${esc(x.span)}"></td>` +
        `<td data-label="Qty"><input type="text" inputmode="numeric" data-sp="${i}" data-f="qty" value="${esc(x.qty)}"></td>` +
        `<td class="del-cell"><button class="del" data-sp-del="${i}" title="Remove">✕</button></td></tr>`;
    });
    $('sp-table').innerHTML = h;
    sp.stair = Object.assign(JSON.parse(JSON.stringify(SPACE_DEFAULTS.stair)), sp.stair);
    const st = sp.stair;
    $('st-rise').value = st.rise; $('st-run').value = st.run; $('st-gap').value = st.maxGap; $('st-mode').value = st.mode;
    $('st-treads').value = st.treads; $('st-per').value = st.perTread; $('st-span').value = st.span;
    $('st-bot').value = st.bottom; $('st-botd').value = st.botD; $('st-top').value = st.top; $('st-topd').value = st.topD; $('st-postw').value = st.postW;
    updateSpace();
  }

  function updateSpace() {
    const sp = state.space;
    const width = parse(sp.width), maxGap = parse(sp.maxGap);
    $('sp-width').classList.toggle('bad', !(width > 0));
    $('sp-gap').classList.toggle('bad', !(maxGap > 0));
    document.querySelectorAll('#sp-table input').forEach(inp => {
      const x = sp.sections[Number(inp.dataset.sp)];
      const bad = inp.dataset.f === 'span' ? x.span !== '' && !(parse(x.span) > 0)
        : inp.dataset.f === 'qty' ? x.qty !== '' && !(Math.floor(Number(x.qty)) >= 1) : false;
      inp.classList.toggle('bad', bad);
    });
    if (!(width > 0) || !(maxGap > 0)) { $('sp-out').innerHTML = '<p class="warn">Enter a valid baluster width and max gap.</p>'; return; }
    let total = 0, body = '';
    sp.sections.forEach((x, i) => {
      const span = parse(x.span), qty = x.qty === '' ? 1 : Math.floor(Number(x.qty));
      if (!(span > 0) || !(qty >= 1)) return;
      const r = O.spaceBalusters({ span, width, maxGap });
      total += r.n * qty;
      const label = esc(x.label || 'Section ' + (i + 1));
      body += `<div class="space-sec"><h3>${label}${qty > 1 ? ' × ' + qty : ''}</h3>` +
        `<p><b>${r.n} baluster${r.n === 1 ? '' : 's'}</b>${qty > 1 ? ` each (${r.n * qty} total)` : ''}, ` +
        `gaps of <b>${esc(fmt(r.gap))}</b> <span class="hint">(${+r.gap.toFixed(4)})</span>, ` +
        `${esc(fmt(r.onCenter))} on center.</p>` + spaceSvg(span, width, r);
      if (r.n) {
        const key = sp.markAt === 'center' ? 'center' : 'edge';
        body += `<p class="space-marks"><span class="hint">Marks from the left post face (${key === 'center' ? 'baluster centers' : 'left edge of each baluster'}):</span><br>` +
          r.marks.map((m, k) => `<span style="white-space:nowrap">${k + 1}: <b>${esc(fmt(m[key]))}</b></span>`).join(' &nbsp; ') + '</p>';
      }
      body += '</div>';
    });
    $('sp-out').innerHTML = body
      ? `<h2>Results</h2><p class="space-total">Total: <b>${total} baluster${total === 1 ? '' : 's'}</b></p>` +
        '<p class="hint">Buy a few extra for damaged or crooked pieces.</p>' + body
      : '<h2>Results</h2><p class="hint">Enter a span to see the layout.</p>';
    updateStair();
  }

  function updateStair() {
    const st = state.space.stair, width = parse(state.space.width);
    const rise = parse(st.rise), run = parse(st.run), maxGap = parse(st.maxGap), span = parse(st.span);
    const treads = Number(st.treads), per = Number(st.perTread), tread = st.mode === 'tread';
    const postW = parse(st.postW), botD = st.botD === '' ? 0 : parse(st.botD), topD = st.topD === '' ? 0 : parse(st.topD);
    const LBL = { floor: 'Post face in front of first riser', tread: 'Post face onto first tread', landing: 'Post face past top riser', ttread: 'Post face back onto last tread' };
    $('st-botd-lbl').firstChild.textContent = (st.bottom === 'tread' ? LBL.tread : LBL.floor) + ' ';
    $('st-topd-lbl').firstChild.textContent = (st.top === 'tread' ? LBL.ttread : LBL.landing) + ' ';
    $('st-botd-lbl').classList.toggle('st-hide', !tread || st.bottom === 'none');
    $('st-topd-lbl').classList.toggle('st-hide', !tread || st.top === 'none');
    $('st-postw-lbl').classList.toggle('st-hide', !tread || (st.bottom === 'none' && st.top === 'none'));
    $('st-botd').classList.toggle('bad', !(botD >= 0));
    $('st-topd').classList.toggle('bad', !(topD >= 0));
    $('st-postw').classList.toggle('bad', !(postW > 0));
    document.querySelectorAll('#space-area .st-tread').forEach(el => el.classList.toggle('st-hide', !tread));
    document.querySelectorAll('#space-area .st-even').forEach(el => el.classList.toggle('st-hide', tread));
    $('st-rise').classList.toggle('bad', !(rise > 0));
    $('st-run').classList.toggle('bad', !(run > 0));
    $('st-gap').classList.toggle('bad', !(maxGap > 0));
    $('st-treads').classList.toggle('bad', st.treads !== '' && !(Math.floor(treads) >= 1));
    $('st-per').classList.toggle('bad', !(Math.floor(per) >= 1));
    $('st-span').classList.toggle('bad', st.span !== '' && !(span > 0));
    const out = $('st-out');
    if (!(width > 0) || !(rise > 0) || !(run > 0) || !(maxGap > 0)) { out.innerHTML = '<p class="warn">Enter a valid baluster width, rise, run and max gap.</p>'; return; }
    if (tread ? st.treads === '' : st.span === '') { out.innerHTML = `<p class="hint">Enter the ${tread ? 'number of treads' : 'level span'} to see the layout.</p>`; return; }
    const r = O.stairBalusters({ mode: st.mode, rise, run, width, maxGap, span, treads, perTread: per,
      bottom: { mode: st.bottom, dist: botD }, top: { mode: st.top, dist: topD } });
    if (!r) { out.innerHTML = `<p class="warn">${tread && Math.floor(per) >= 1 ? 'That many balusters will not fit on one tread, or the newel posts leave no room.' : 'Check the values above.'}</p>`; return; }
    const ang = (+r.deg.toFixed(1)) + '°';
    const key = state.space.markAt === 'center' ? 'center' : 'edge';
    let h = `<div class="space-sec"><p>Stair angle <b>${ang}</b>. Cut the top of each baluster at <b>${ang}</b> (set the miter saw to ${ang}).</p>` +
      `<p><b>${r.n} baluster${r.n === 1 ? '' : 's'}</b>${tread ? ` (${r.perTread} per tread)` : ''}, ` +
      `level gap <b>${esc(fmt(r.gap))}</b> <span class="hint">(${+r.gap.toFixed(4)})</span>, ${esc(fmt(r.onCenter))} on center.</p>` +
      `<p>Along the rail: gap ${esc(fmt(r.railGap))}, ${esc(fmt(r.railOnCenter))} on center` +
      `${tread ? '' : `, rail length between posts ${esc(fmt(r.railSpan))}`}.</p>`;
    if (!r.ok) h += `<p class="warn">The ${esc(fmt(r.gap))} gap is over your ${esc(fmt(maxGap))} max. Use at least ${r.minPerTread} per tread.</p>`;
    if (tread && r.removed) h += `<p class="hint">${r.removed} baluster${r.removed === 1 ? ' is' : 's are'} left out where the newel post${r.bFace !== null && r.tFace !== null ? 's sit' : ' sits'}.</p>`;
    if (tread && r.added) h += `<p class="hint">${r.added} extra baluster${r.added === 1 ? '' : 's'} added to close the gap at the newel post${r.added === 1 ? '' : 's'}.</p>`;
    if (tread && r.bottomGap !== null) h += `<p>Bottom newel to first baluster: <b>${esc(fmt(r.bottomGap))}</b> level.</p>`;
    if (tread && r.topGap !== null) h += `<p>Last baluster to top newel: <b>${esc(fmt(r.topGap))}</b> level.</p>`;
    h += stairSvg(rise, run, width, r, tread ? Math.min(Math.floor(treads), 20) : 0, span, postW);
    if (r.n) {
      const lbl = key === 'center' ? 'baluster centers' : 'left edge of each baluster';
      const list = (ms) => ms.map((m, k) => `<span style="white-space:nowrap">${k + 1}: <b>${esc(fmt(m[key]))}</b></span>`).join(' &nbsp; ');
      h += tread
        ? `<p class="space-marks"><span class="hint">On each ${r.bFace !== null || r.tFace !== null ? 'full ' : ''}tread, measured level from the back of the tread (face of the riser above) (${lbl}):</span><br>${list(r.marks)}</p>` +
          (r.nearBottom.length ? `<p class="space-marks"><span class="hint">First tread, measured level up the stair from the bottom newel face (${lbl}):</span><br>${list(r.nearBottom.map(e => ({ edge: e, center: e + width / 2 })))}</p>` : '') +
          (r.nearTop.length ? `<p class="space-marks"><span class="hint">Last tread, measured level down the stair from the top newel face (${key === 'center' ? 'baluster centers' : 'nearest edge of each baluster'}):</span><br>${list(r.nearTop.map(e => ({ edge: e, center: e + width / 2 })))}</p>` : '')
        : `<p class="space-marks"><span class="hint">Measured level from the lower post face (${lbl}):</span><br>${list(r.marks)}</p>` +
          `<p class="space-marks"><span class="hint">Same marks measured along the rail:</span><br>${list(r.railMarks)}</p>`;
    }
    out.innerHTML = h + '</div>';
  }

  // Side view of the stair: treads, plumb balusters, newel posts and the sloped rail.
  // u is measured level from the first riser face, increasing up the stair.
  function stairSvg(rise, run, width, r, treads, span, postW) {
    const tan = rise / run, bh = 30;
    let n = treads, pos, bFace = r.bFace, tFace = r.tFace;
    if (r.mode === 'tread') pos = r.pos;
    else { n = Math.max(1, Math.ceil(span / run)); pos = r.marks.map(m => m.edge); bFace = 0; tFace = span; }
    const pw = postW > 0 ? postW : 3.5;
    const x0 = Math.min(0, bFace !== null && bFace !== undefined ? bFace - pw : 0) - 2;
    const x1 = Math.max(n * run, tFace !== null && tFace !== undefined ? tFace + pw : 0) + 2;
    const H = (n + 1) * rise + bh + 8, W = x1 - x0;
    const floorAt = u => u < 0 ? 0 : u >= n * run ? (n + 1) * rise : (Math.floor(u / run) + 1) * rise;
    const Y = h => H - h, X = u => u - x0;
    const railAt = u => rise + u * tan + bh;
    let path = `M${X(x0)} ${Y(0)} L${X(0)} ${Y(0)}`;
    for (let t = 0; t < n; t++) path += ` L${X(t * run)} ${Y((t + 1) * rise)} L${X((t + 1) * run)} ${Y((t + 1) * rise)}`;
    path += ` L${X(n * run)} ${Y((n + 1) * rise)} L${X(x1)} ${Y((n + 1) * rise)} L${X(x1)} ${Y(0)} Z`;
    let h = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Stair baluster layout">` +
      `<path d="${path}" fill="#c9b48f"/>`;
    const railFrom = bFace !== null && bFace !== undefined ? bFace : x0, railTo = tFace !== null && tFace !== undefined ? tFace : x1;
    pos.forEach(u => {
      const bot = floorAt(u + width / 2);
      h += `<polygon points="${X(u)},${Y(railAt(u))} ${X(u + width)},${Y(railAt(u + width))} ${X(u + width)},${Y(bot)} ${X(u)},${Y(bot)}" fill="var(--piece)" stroke="var(--piece-line)" stroke-width="0.15"/>`;
    });
    h += `<polygon points="${X(railFrom)},${Y(railAt(railFrom))} ${X(railTo)},${Y(railAt(railTo))} ${X(railTo)},${Y(railAt(railTo) + 2.5)} ${X(railFrom)},${Y(railAt(railFrom) + 2.5)}" fill="#8a5a2b"/>`;
    const post = (from, to) => {
      const base = floorAt((from + to) / 2), topH = railAt(Math.max(from, to)) + 6;
      h += `<rect x="${X(Math.min(from, to))}" y="${Y(topH)}" width="${Math.abs(to - from)}" height="${topH - base}" fill="#5a3d22"/>`;
    };
    if (bFace !== null && bFace !== undefined) post(bFace - pw, bFace);
    if (tFace !== null && tFace !== undefined) post(tFace, tFace + pw);
    return h + '</svg>';
  }

  // To-scale drawing: posts at each end, rail on top, balusters between.
  function spaceSvg(span, width, r) {
    const post = Math.max(3.5, width * 2), W = span + post * 2, H = 34, top = 4, bh = 26;
    let h = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Baluster layout, to scale">` +
      `<rect x="0" y="0" width="${post}" height="${H}" fill="#5a3d22"/>` +
      `<rect x="${post + span}" y="0" width="${post}" height="${H}" fill="#5a3d22"/>` +
      `<rect x="${post}" y="0" width="${span}" height="${top}" fill="#8a5a2b"/>`;
    r.marks.forEach(m => {
      h += `<rect x="${post + m.edge}" y="${top}" width="${width}" height="${bh}" fill="var(--piece)" stroke="var(--piece-line)" stroke-width="0.15"/>`;
    });
    return h + '</svg>';
  }

  $('space-area').addEventListener('input', e => {
    const t = e.target, sp = state.space;
    if (t.id === 'sp-width') sp.width = t.value;
    else if (t.id === 'sp-gap') sp.maxGap = t.value;
    else if (t.id === 'sp-mark') sp.markAt = t.value;
    else if (t.id && t.id.startsWith('st-')) {
      const f = { 'st-rise': 'rise', 'st-run': 'run', 'st-gap': 'maxGap', 'st-mode': 'mode', 'st-treads': 'treads', 'st-per': 'perTread', 'st-span': 'span',
        'st-bot': 'bottom', 'st-botd': 'botD', 'st-top': 'top', 'st-topd': 'topD', 'st-postw': 'postW' }[t.id];
      if (!f) return;
      sp.stair[f] = t.value;
    }
    else if (t.dataset.sp) sp.sections[Number(t.dataset.sp)][t.dataset.f] = t.value;
    else return;
    save(); updateSpace();
  });
  $('space-area').addEventListener('click', e => {
    const t = e.target;
    if (t.id === 'sp-add') {
      state.space.sections.push({ label: 'Section ' + (state.space.sections.length + 1), span: '', qty: '1' });
      save(); renderSpace();
    } else if (t.dataset.spDel) {
      state.space.sections.splice(Number(t.dataset.spDel), 1);
      save(); renderSpace();
    }
  });

  // ---------- Events ----------

  document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => {
    state.tab = b.dataset.tab;
    if (isCalc() && state.calc) state.calc.mode = 'keypad'; // the keypad is the default view each time the tab opens
    if (isCalc()) { calcUnits = 'imperial'; kp.entry = null; kp.items = []; kp.shown = null; }
    save(); renderAll(); $('results').hidden = true;
  }));

  document.addEventListener('input', e => {
    const t = e.target;
    if (!t.dataset.list) return;
    const row = cur()[t.dataset.list][Number(t.dataset.i)];
    row[t.dataset.f] = t.type === 'checkbox' ? t.checked : t.value;
    if (t.dataset.f === 'type') { save(); renderAll(); return; }
    if (t.dataset.f === 'length' || t.dataset.f === 'width' || t.dataset.f === 'height') {
      t.classList.toggle('bad', t.value !== '' && !(parse(t.value) > 0));
    }
    save();
  });

  document.addEventListener('click', e => {
    const t = e.target;
    if (t.dataset.del) {
      cur()[t.dataset.del].splice(Number(t.dataset.i), 1);
      save(); renderAll();
    }
  });

  // Switch units, converting every entered length so 96" becomes 243.8 cm rather than 96 cm.
  function setUnits(next) {
    const prev = state.units;
    if (next === prev) return;
    const conv = (obj, keys) => keys.forEach(k => {
      if (!obj || obj[k] === undefined || String(obj[k]).trim() === '') return;
      const v = O.parseLength(obj[k], prev);
      if (isFinite(v)) obj[k] = inchesToField(O.toInches(v, prev), next);
    });
    ['board', 'sheet', 'trim'].forEach(tab => {
      const t = state[tab]; if (!t) return;
      conv(t, ['kerf', 'trim', 'minOff', 'allow', 'casing']);
      t.stocks.forEach(x => conv(x, ['length', 'width']));
      t.cuts.forEach(x => conv(x, ['length', 'width', 'height']));
    });
    if (state.space) {
      conv(state.space, ['width', 'maxGap']);
      (state.space.sections || []).forEach(x => conv(x, ['span']));
      conv(state.space.stair, ['rise', 'run', 'maxGap', 'span', 'botD', 'topD', 'postW']);
    }
    state.units = next;
    save(); renderAll();
  }
  $('set-units').addEventListener('change', e => setUnits(e.target.value));
  document.querySelectorAll('#unit-toggle button').forEach(b => b.addEventListener('click', () => {
    if (isCalc()) setCalcUnits(b.dataset.units); else setUnits(b.dataset.units);
  }));
  $('set-kerf').addEventListener('input', e => { cur().kerf = e.target.value; save(); });
  $('set-trim').addEventListener('input', e => { cur().trim = e.target.value; save(); });
  $('set-minoff').addEventListener('input', e => { cur().minOff = e.target.value; save(); });
  $('set-allow').addEventListener('input', e => { cur().allow = e.target.value; save(); });
  $('set-casing').addEventListener('input', e => { cur().casing = e.target.value; save(); });

  $('add-stock').addEventListener('click', () => {
    cur().stocks.push(isSheet() ? { name: '', length: '', width: '', qty: '', price: '' } : { name: '', length: '', qty: '', price: '' });
    save(); renderAll();
  });
  $('stock-preset').addEventListener('change', e => {
    const p = PRESETS[state.tab][Number(e.target.value)];
    if (!p) return;
    const row = { name: p.name, length: fromInches(p.length), qty: '', price: '' };
    if (p.width) row.width = fromInches(p.width);
    cur().stocks.push(row);
    save(); renderAll();
  });
  $('add-cut').addEventListener('click', () => {
    cur().cuts.push(isSheet() ? { label: '', length: '', width: '', qty: '1', rotate: true }
      : isTrim() ? { type: 'wall', label: 'Wall ' + (cur().cuts.length + 1), length: '', height: '', qty: '1' }
      : { label: '', length: '', qty: '1' });
    save(); renderAll();
  });
  $('clear-cuts').addEventListener('click', () => {
    if (!confirm('Remove all cuts from this list?')) return;
    cur().cuts = []; save(); renderAll(); $('results').hidden = true;
  });
  $('print').addEventListener('click', () => window.print());
  $('optimize').addEventListener('click', runOptimize);
  $('load-sample').addEventListener('click', loadSample);

  function loadSample() {
    if (!confirm('Replace the current ' + (isSheet() ? 'sheet' : isTrim() ? 'trim' : 'lumber') + ' list with a sample project?')) return;
    state.units = 'imperial';
    if (isTrim()) {
      Object.assign(state.trim, {
        kerf: '1/8', trim: '0', minOff: '12', allow: '1', casing: '2 1/4',
        stocks: [
          { name: 'Baseboard 12\'', length: "12'", qty: '', price: '14' },
          { name: 'Baseboard 16\'', length: "16'", qty: '', price: '18' },
        ],
        cuts: [
          { type: 'wall', label: 'North wall', length: "17' 4", height: '', qty: '1' },
          { type: 'wall', label: 'South wall', length: "17' 4", height: '', qty: '1' },
          { type: 'wall', label: 'East wall', length: "12' 2", height: '', qty: '1' },
          { type: 'wall', label: 'West (left of door)', length: "5' 1", height: '', qty: '1' },
          { type: 'wall', label: 'West (right of door)', length: "3' 9", height: '', qty: '1' },
          { type: 'door', label: 'Entry door', length: '36', height: '80', qty: '1' },
          { type: 'window', label: 'Window', length: '48', height: '36', qty: '2' },
        ],
      });
    } else if (isSheet()) {
      Object.assign(state.sheet, {
        kerf: '0', trim: '0', minOff: '6',
        stocks: [
          { name: 'Drywall 4x8', length: "8'", width: "4'", qty: '', price: '14' },
          { name: 'Drywall 4x12', length: "12'", width: "4'", qty: '', price: '20' },
        ],
        cuts: [
          { label: 'Wall A', length: "11' 6", width: "4'", qty: '2', rotate: true },
          { label: 'Wall B', length: "9' 2", width: "4'", qty: '2', rotate: true },
          { label: 'Over door', length: '36', width: '14', qty: '1', rotate: true },
          { label: 'Under window', length: '40', width: '30', qty: '2', rotate: true },
          { label: 'Closet return', length: '22', width: '48', qty: '2', rotate: true },
        ],
      });
    } else {
      Object.assign(state.board, {
        kerf: '1/8', trim: '0', minOff: '12',
        stocks: [
          { name: '2x6 x 8\'', length: "8'", qty: '', price: '6.50' },
          { name: '2x6 x 10\'', length: "10'", qty: '', price: '8.20' },
          { name: '2x6 x 12\'', length: "12'", qty: '', price: '9.90' },
        ],
        cuts: [
          { label: 'Joist', length: "9' 9", qty: '8' },
          { label: 'Rim', length: "7' 3-1/2", qty: '2' },
          { label: 'Blocking', length: '22 1/2', qty: '6' },
          { label: 'Stair stringer', length: "5' 2", qty: '3' },
        ],
      });
    }
    save(); renderAll(); runOptimize();
  }

  // ---------- Optimize & results ----------

  function collect() {
    const errors = [];
    const sheet = isSheet();
    const num = (v, what) => { const n = parse(v); if (!(n >= 0)) errors.push(`${what}: "${v}" is not a valid size`); return n || 0; };
    const opts = {
      kerf: num(cur().kerf || '0', 'Kerf'),
      trim: num(cur().trim || '0', 'Edge trim'),
      minOffcut: num(cur().minOff || '0', 'Keep offcuts'),
    };
    const stocks = [];
    cur().stocks.forEach((s, i) => {
      if (!s.length && !s.name) return;
      const L = parse(s.length), W = sheet ? parse(s.width) : 0;
      const name = s.name || `Stock ${i + 1}`;
      if (!(L > 0) || (sheet && !(W > 0))) { errors.push(`Stock "${name}": enter a valid size`); return; }
      const qty = String(s.qty).trim() === '' ? Infinity : Math.floor(Number(s.qty));
      if (!(qty >= 0)) { errors.push(`Stock "${name}": qty must be a number or blank`); return; }
      const price = Number(String(s.price).replace(/[$,]/g, '')) || 0;
      // For sheets, keep length as the long side for nicer drawings
      stocks.push(sheet ? { name, length: Math.max(L, W), width: Math.min(L, W), qty, price } : { name, length: L, qty, price });
    });
    const cuts = [];
    let splices = 0;
    if (isTrim()) {
      const allowance = num(cur().allow || '0', 'Extra per piece');
      const casingWidth = num(cur().casing || '0', 'Casing width');
      const rows = [];
      cur().cuts.forEach((c, i) => {
        if (!c.length && !c.label) return;
        const label = c.label || `Item ${i + 1}`;
        const L = parse(c.length), H = c.type === 'wall' ? 0 : parse(c.height);
        if (!(L > 0) || (c.type !== 'wall' && !(H > 0))) { errors.push(`"${label}": enter a valid ${c.type === 'wall' ? 'length' : 'width and height'}`); return; }
        const qty = Math.floor(Number(c.qty || 1));
        if (!(qty > 0)) { errors.push(`"${label}": qty must be at least 1`); return; }
        rows.push({ type: c.type || 'wall', label, length: L, height: H, qty });
      });
      const maxPiece = stocks.reduce((m, s) => Math.max(m, s.length - 2 * opts.trim), 0);
      if (maxPiece > allowance) {
        const t = O.expandTrim(rows, { allowance, casingWidth, maxPiece });
        cuts.push(...t.cuts);
        splices = t.splices;
      }
      if (!stocks.length) errors.push('Add at least one stock size.');
      if (!rows.length) errors.push('Add at least one wall, door or window.');
      return { stocks, cuts, opts, errors, splices };
    }
    cur().cuts.forEach((c, i) => {
      if (!c.length && !c.label) return;
      const L = parse(c.length), W = sheet ? parse(c.width) : 0;
      const label = c.label || `Cut ${i + 1}`;
      if (!(L > 0) || (sheet && !(W > 0))) { errors.push(`Cut "${label}": enter a valid size`); return; }
      const qty = Math.floor(Number(c.qty || 1));
      if (!(qty > 0)) { errors.push(`Cut "${label}": qty must be at least 1`); return; }
      cuts.push(sheet ? { label, length: L, width: W, qty, rotate: !!c.rotate } : { label, length: L, qty });
    });
    if (!stocks.length) errors.push('Add at least one stock size.');
    if (!cuts.length) errors.push('Add at least one cut.');
    return { stocks, cuts, opts, errors };
  }

  // auto = re-run after an edit: don't scroll, and keep the old results (marked out of date) while inputs are incomplete.
  function runOptimize(auto) {
    const { stocks, cuts, opts, errors, splices } = collect();
    const out = $('results');
    out.hidden = false;
    if (errors.length && auto === true) {
      const old = out.querySelector('.stale-note');
      if (old) old.remove();
      out.classList.add('stale');
      out.insertAdjacentHTML('afterbegin', '<p class="stale-note warn">Results are out of date until these are fixed: ' +
        errors.map(esc).join(' ') + '</p>');
      return;
    }
    out.classList.remove('stale');
    if (errors.length) {
      out.innerHTML = '<h2>Please fix these first</h2><ul>' + errors.map(e => `<li class="warn">${esc(e)}</li>`).join('') + '</ul>';
      return;
    }
    const res = isSheet() ? O.optimize2D(stocks, cuts, opts) : O.optimize1D(stocks, cuts, opts);
    out.innerHTML = renderResults(res, cuts, opts, splices);
    if (auto !== true) out.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const money = v => '$' + v.toFixed(2);
  const area = a => state.units === 'metric' ? (a / 1e6).toFixed(2) + ' m²' : state.units === 'cm' ? (a / 1e4).toFixed(2) + ' m²' : (a / 144).toFixed(1) + ' sq ft';

  function renderResults(res, cuts, opts, splices) {
    const sheet = res.kind === 'sheet';
    const pieceCount = cuts.reduce((t, c) => t + c.qty, 0);
    let h = '<h2>Recommended layout</h2>';
    if (isTrim()) {
      h += '<div class="order">Order: ' + res.purchase.map(p => `<b>${p.count} × ${esc(p.stock.name)}</b>`).join(' + ') +
        (res.priced ? ` (${money(res.cost)})` : '') + '</div>';
      const total = cuts.reduce((t, c) => t + c.length * c.qty, 0);
      h += `<p class="hint">Total trim needed ${fmt(total)} including ${fmt(Number(cur().allow ? parse(cur().allow) : 0) || 0)} extra per piece` +
        (splices ? `, with ${splices} splice joint${splices > 1 ? 's' : ''} where walls are longer than your longest stock` : '') +
        '. Many installers add about 10% for mistakes and bad boards.</p>';
    }
    h += '<div class="summary">';
    h += stat(res.count, sheet ? 'sheets needed' : 'boards needed');
    if (res.priced) h += stat(money(res.cost), 'material cost');
    h += stat(res.wastePct.toFixed(1) + '%', 'waste (incl. offcuts)');
    h += stat((pieceCount - res.unplaced.length) + ' / ' + pieceCount, 'pieces placed');
    h += '</div>';

    if (res.unplaced.length) {
      h += '<p class="warn">Could not place: ' + res.unplaced.map(p => esc(p.label) + ' (' + sizeStr(p, sheet) + ')').join(', ') +
        '. They are larger than every stock size, or you ran out of stock.</p>';
    }

    h += '<h3>Shopping list</h3><table class="list"><tr><th>Stock</th><th>Size</th><th>Qty</th>' + (res.priced ? '<th>Cost</th>' : '') + '</tr>';
    res.purchase.forEach(p => {
      h += `<tr><td>${esc(p.stock.name)}</td><td>${sizeStr(p.stock, sheet)}</td><td>${p.count}</td>` +
        (res.priced ? `<td>${money(p.cost)}</td>` : '') + '</tr>';
    });
    h += '</table>';

    const kerfNote = opts.kerf ? ` Each cut removes ${fmt(opts.kerf)} of kerf.` : '';
    h += `<p class="hint">Diagrams are to scale.${kerfNote}</p>`;

    res.boards.forEach(b => { h += sheet ? renderSheet(b, opts) : renderBoard(b, opts); });

    const offcuts = collectOffcuts(res, sheet);
    if (offcuts.length) {
      h += '<h3>Reusable offcuts</h3><ul>' + offcuts.map(o => `<li>${o}</li>`).join('') + '</ul>';
    }
    if (sheet) h += `<p class="hint">Total stock ${area(res.totalStock)}, pieces ${area(res.totalUsed)}.</p>`;
    return h;
  }

  function stat(v, label) { return `<div class="stat"><b>${v}</b><span>${label}</span></div>`; }
  function sizeStr(x, sheet) { return sheet ? fmt(x.length) + ' × ' + fmt(x.width) : fmt(x.length); }

  // Stable color per cut line
  function color(i) {
    const hues = [30, 200, 120, 280, 0, 60, 170, 330, 240, 90];
    return `hsl(${hues[i % hues.length]} 55% 78%)`;
  }

  function renderBoard(b, opts) {
    const W = 900, H = 46, s = W / b.stock.length;
    let svg = `<svg viewBox="0 0 ${W + 2} ${H + 2}" width="${W + 2}" xmlns="http://www.w3.org/2000/svg">` + hatchDef() +
      `<rect x="1" y="1" width="${W}" height="${H}" fill="url(#hatch)" stroke="#555"/>`;
    b.pieces.forEach(pl => {
      const x = 1 + pl.offset * s, w = pl.piece.length * s;
      svg += `<rect x="${x}" y="1" width="${w}" height="${H}" fill="${color(pl.piece.cutIndex)}" stroke="#8a5a2b"/>`;
      if (w > 40) svg += `<text x="${x + w / 2}" y="${H / 2 - 2}" font-size="12" text-anchor="middle">${esc(pl.piece.label)}</text>` +
        `<text x="${x + w / 2}" y="${H / 2 + 13}" font-size="11" text-anchor="middle">${esc(fmt(pl.piece.length))}</text>`;
    });
    svg += '</svg>';
    let steps = '<ol>';
    let pos = opts.trim || 0;
    if (opts.trim) steps += `<li>Trim ${fmt(opts.trim)} off the end.</li>`;
    b.pieces.forEach(pl => {
      pos = pl.offset + pl.piece.length;
      steps += `<li>Mark at ${fmt(pos)} from the end and cut: <b>${esc(pl.piece.label)}</b> (${fmt(pl.piece.length)})</li>`;
    });
    steps += '</ol>';
    const left = b.remainder > 0.01 ? ` · left over ${fmt(b.remainder)}` + (b.offcut ? ' (keep)' : ' (scrap)') : '';
    return `<div class="layout"><h3>Board ${b.number}: ${esc(b.stock.name)} (${fmt(b.stock.length)})${left}</h3>${svg}${steps}</div>`;
  }

  function renderSheet(sh, opts) {
    const maxW = 640;
    const sc = maxW / sh.stock.length;
    const W = sh.stock.length * sc, H = sh.stock.width * sc;
    let svg = `<svg viewBox="0 0 ${W + 2} ${H + 2}" width="${W + 2}" xmlns="http://www.w3.org/2000/svg">` + hatchDef() +
      `<rect x="1" y="1" width="${W}" height="${H}" fill="url(#hatch)" stroke="#555"/>`;
    sh.placements.forEach(pl => {
      const x = 1 + pl.x * sc, y = 1 + pl.y * sc, w = pl.w * sc, h = pl.h * sc;
      svg += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${color(pl.piece.cutIndex)}" stroke="#8a5a2b"/>`;
      if (w > 44 && h > 26) {
        svg += `<text x="${x + w / 2}" y="${y + h / 2 - 3}" font-size="12" text-anchor="middle">${esc(pl.piece.label)}</text>` +
          `<text x="${x + w / 2}" y="${y + h / 2 + 12}" font-size="11" text-anchor="middle">${esc(fmt(pl.w))} × ${esc(fmt(pl.h))}</text>`;
      }
    });
    svg += '</svg>';
    let steps = '<ol>';
    sh.placements.forEach(pl => {
      steps += `<li><b>${esc(pl.piece.label)}</b> ${fmt(pl.w)} × ${fmt(pl.h)} at ${fmt(pl.x)} across, ${fmt(pl.y)} down` +
        (pl.rotated ? ' (rotated)' : '') + '</li>';
    });
    steps += '</ol>';
    return `<div class="layout"><h3>Sheet ${sh.number}: ${esc(sh.stock.name)} (${fmt(sh.stock.length)} × ${fmt(sh.stock.width)})</h3>${svg}` +
      `<p class="hint">Positions are measured from the top-left corner along the long edge. Every cut runs edge to edge.</p>${steps}</div>`;
  }

  function hatchDef() {
    return '<defs><pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">' +
      '<rect width="8" height="8" fill="#f3f0ea"/><line x1="0" y1="0" x2="0" y2="8" stroke="#cfc8b8" stroke-width="2"/></pattern></defs>';
  }

  function collectOffcuts(res, sheet) {
    const out = [];
    res.boards.forEach(b => {
      if (sheet) b.offcuts.slice(0, 3).forEach(o => out.push(`${fmt(o.w)} × ${fmt(o.h)} from sheet ${b.number}`));
      else if (b.offcut) out.push(`${fmt(b.offcut)} from board ${b.number} (${esc(b.stock.name)})`);
    });
    return out;
  }

  renderAll();

  // Launched from the home-screen icon on a phone: open straight onto the full-screen keypad
  // (header and tabs sit just above it; scroll up to reach them).
  const standalone = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone;
  if (standalone && isCalc() && state.calc.mode === 'keypad' && matchMedia('(max-width: 640px)').matches) {
    requestAnimationFrame(() => document.querySelector('.kp-screen').scrollIntoView({ block: 'start' }));
  }
})();
