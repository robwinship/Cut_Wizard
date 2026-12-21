/* Cut Wizard optimizer: pure functions, no DOM.
 * All lengths are plain numbers in one base unit (inches for imperial, mm for metric).
 */
(function (root) {
  'use strict';

  const EPS = 1e-6;

  // ---------- Parsing & formatting ----------

  // Accepts: 87.5 | 87 1/2 | 7' 3-1/2" | 7'3.5 | 8' | 3/4 | 96in | 8ft
  function parseLength(input, units) {
    if (input === null || input === undefined) return NaN;
    let s = String(input).trim().toLowerCase();
    if (!s) return NaN;
    if (units === 'metric' || units === 'cm') {
      // Plain number in the active unit; an explicit mm/cm suffix is converted.
      const m = s.match(/^(-?\d*\.?\d+)\s*(mm|cm)?$/);
      if (!m) return NaN;
      const v = Number(m[1]), suf = m[2] || (units === 'cm' ? 'cm' : 'mm');
      const mmVal = suf === 'cm' ? v * 10 : v;
      return units === 'cm' ? mmVal / 10 : mmVal;
    }
    s = s.replace(/feet|foot|ft/g, "'").replace(/inches|inch|in/g, '"').replace(/[’′]/g, "'").replace(/[”″]/g, '"');
    let feet = 0;
    const fIdx = s.indexOf("'");
    if (fIdx >= 0) {
      feet = parseNumberWithFraction(s.slice(0, fIdx));
      if (isNaN(feet)) return NaN;
      s = s.slice(fIdx + 1);
    }
    s = s.replace(/"/g, '').trim();
    let inches = 0;
    if (s) {
      inches = parseNumberWithFraction(s);
      if (isNaN(inches)) return NaN;
    }
    return feet * 12 + inches;
  }

  // "3", "3.5", "3 1/2", "3-1/2", "1/2"
  function parseNumberWithFraction(str) {
    let s = str.trim();
    const neg = s.startsWith('-');
    if (neg) s = s.slice(1).trim();
    if (!s) return 0;
    const v = parseUnsignedFraction(s);
    return neg ? -v : v;
  }

  function parseUnsignedFraction(s) {
    let m = s.match(/^(\d+(?:\.\d+)?)$/);
    if (m) return Number(m[1]);
    m = s.match(/^(\d+)[\s-]+(\d+)\/(\d+)$/);
    if (m) return Number(m[1]) + Number(m[2]) / Number(m[3]);
    m = s.match(/^(\d+)\/(\d+)$/);
    if (m) return Number(m[1]) / Number(m[2]);
    return NaN;
  }

  function gcd(a, b) { return b ? gcd(b, a % b) : a; }

  // Per-inch factor for each unit system (imperial base unit is the inch).
  const PER_INCH = { imperial: 1, metric: 25.4, cm: 2.54 };
  function toInches(v, units) { return v / (PER_INCH[units] || 1); }
  function fromInchesTo(inch, units) { return inch * (PER_INCH[units] || 1); }

  // Imperial: 87.5 -> 7' 3-1/2"  (rounded to 1/16)
  function formatLength(v, units) {
    if (!isFinite(v)) return '—';
    if (units === 'metric') return (Math.round(v * 10) / 10) + ' mm';
    if (units === 'cm') return (Math.round(v * 10) / 10) + ' cm';
    return formatFraction(v, 16, { feet: true });
  }

  // Inches as a fraction rounded to 1/denom. feet:true gives 7' 3-1/2", otherwise 87-1/2".
  function formatFraction(v, denom, o) {
    if (!isFinite(v)) return '—';
    denom = denom || 16;
    const useFeet = !!(o && o.feet);
    let parts = Math.round(v * denom);
    const neg = parts < 0;
    parts = Math.abs(parts);
    const whole = Math.floor(parts / denom);
    const frac = parts % denom;
    const feet = useFeet ? Math.floor(whole / 12) : 0;
    const inch = useFeet ? whole % 12 : whole;
    let fracStr = '';
    if (frac) { const g = gcd(frac, denom); fracStr = (frac / g) + '/' + (denom / g); }
    let inchStr;
    if (inch && fracStr) inchStr = inch + '-' + fracStr + '"';
    else if (fracStr) inchStr = fracStr + '"';
    else inchStr = inch + '"';
    let out;
    if (feet && !inch && !frac) out = feet + "'";
    else if (feet) out = feet + "' " + inchStr;
    else out = inchStr;
    return (neg && parts ? '-' : '') + out;
  }

  // ---------- Length arithmetic ----------

  // A length token: optional feet, then inches as 3, 3.5, 3/4, 3-1/2 or 3 1/2, optional ".
  // A "/" touching digits on both sides is part of a fraction; "3 / 4" is division.
  const LEN_TOKEN = /^(?:\d+(?:\.\d+)?\s*'\s*)?(?:\d+(?:\.\d+)?(?:(?:-|\s+)\d+\/\d+|\/\d+)?\s*"?)?/;

  // Evaluates e.g. 7' 3-1/2" + 5/8 * 2 - (1 1/2). Returns inches, or NaN if invalid.
  // units 'metric' or 'cm': a bare number means mm or cm; ' and " still mean feet and inches.
  function evalLengthExpr(input, units) {
    const metric = units === 'metric' || units === 'cm';
    let s = String(input == null ? '' : input).toLowerCase()
      .replace(/feet|foot|ft/g, "'").replace(/inches|inch|in/g, '"')
      .replace(/[’′]/g, "'").replace(/[”″]/g, '"').replace(/[×x]/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-');
    const toks = [];
    let i = 0;
    while (i < s.length) {
      const c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      if ('+-*/()'.includes(c)) { toks.push(c); i++; continue; }
      const mm = s.slice(i).match(/^(\d+(?:\.\d+)?)\s*(mm|cm)/);
      if (mm) { toks.push(Number(mm[1]) * (mm[2] === 'cm' ? 10 : 1) / 25.4); i += mm[0].length; continue; }
      const m = s.slice(i).match(LEN_TOKEN);
      if (!m || !m[0].trim()) return NaN;
      const v = metric && !/['"]/.test(m[0]) ? toInches(parseLength(m[0].trim(), units), units) : parseLength(m[0], 'imperial');
      if (isNaN(v)) return NaN;
      toks.push(v); i += m[0].length;
    }
    if (!toks.length) return NaN;
    let p = 0;
    const peek = () => toks[p];
    function expr() {
      let v = term();
      while (peek() === '+' || peek() === '-') { const op = toks[p++]; const r = term(); v = op === '+' ? v + r : v - r; }
      return v;
    }
    function term() {
      let v = unary();
      while (peek() === '*' || peek() === '/') { const op = toks[p++]; const r = unary(); v = op === '*' ? v * r : v / r; }
      return v;
    }
    function unary() {
      if (peek() === '-') { p++; return -unary(); }
      if (peek() === '+') { p++; return unary(); }
      const t = toks[p++];
      if (typeof t === 'number') return t;
      if (t === '(') { const v = expr(); if (toks[p++] !== ')') return NaN; return v; }
      return NaN;
    }
    const v = expr();
    return p === toks.length && isFinite(v) ? v : NaN;
  }

  // Split a length into n equal pieces: piece size and the cumulative marks.
  function divideEvenly(len, n) {
    n = Math.floor(n);
    if (!(len > 0) || !(n >= 1)) return null;
    const piece = len / n;
    const marks = [];
    for (let k = 1; k < n; k++) marks.push(piece * k);
    return { piece, marks };
  }

  // ---------- Helpers ----------

  function expandPieces(cuts) {
    const out = [];
    cuts.forEach((c, ci) => {
      for (let i = 0; i < c.qty; i++) {
        out.push(Object.assign({}, c, { id: ci + ':' + i, cutIndex: ci, copy: i + 1 }));
      }
    });
    return out;
  }

  function hasAllPrices(stocks) {
    return stocks.length > 0 && stocks.every(s => s.price > 0);
  }

  // ---------- 1D (boards) ----------
  // stocks: [{name, length, qty (Infinity ok), price}]
  // cuts:   [{label, length, qty}]
  // opts:   {kerf, trim, minOffcut}
  function optimize1D(stocks, cuts, opts) {
    const kerf = opts.kerf || 0, trim = opts.trim || 0;
    const pieces = expandPieces(cuts).sort((a, b) => b.length - a.length);
    const usable = s => s.length - 2 * trim;

    const strategies = [];
    // Open new boards from a single stock type (one per type), plus smallest-fit / largest-first mixes.
    stocks.forEach((_, i) => strategies.push({ pick: 'only', index: i }));
    strategies.push({ pick: 'smallest' });
    strategies.push({ pick: 'largest' });

    let best = null;
    for (const strat of strategies) {
      for (const fit of ['first', 'best']) {
        const res = run1D(pieces, stocks, kerf, trim, usable, strat, fit);
        downsize1D(res, stocks, kerf, trim, usable);
        finalize1D(res, stocks, opts);
        if (!best || better(res, best)) best = res;
      }
    }
    return best;
  }

  function run1D(pieces, stocks, kerf, trim, usable, strat, fit) {
    const remainingQty = stocks.map(s => s.qty);
    const boards = [];
    const unplaced = [];
    for (const p of pieces) {
      // Fit into an open board
      let target = null, targetLeft = Infinity;
      for (const b of boards) {
        const left = usable(stocks[b.stockIndex]) - b.used - p.length;
        if (left >= -EPS) {
          if (fit === 'first') { target = b; break; }
          if (left < targetLeft) { target = b; targetLeft = left; }
        }
      }
      if (!target) {
        const si = chooseStock1D(stocks, remainingQty, p.length, usable, strat);
        if (si < 0) { unplaced.push(p); continue; }
        remainingQty[si]--;
        target = { stockIndex: si, used: 0, pieces: [] };
        boards.push(target);
      }
      target.pieces.push({ piece: p, offset: trim + target.used });
      target.used += p.length + kerf;
    }
    return { kind: 'board', boards, unplaced };
  }

  function chooseStock1D(stocks, remainingQty, len, usable, strat) {
    const ok = i => remainingQty[i] > 0 && usable(stocks[i]) + EPS >= len;
    if (strat.pick === 'only') {
      if (ok(strat.index)) return strat.index;
      // fall back to smallest that fits if the chosen type can't take it
    }
    let bestI = -1;
    for (let i = 0; i < stocks.length; i++) {
      if (!ok(i)) continue;
      if (bestI < 0) { bestI = i; continue; }
      const a = stocks[i].length, b = stocks[bestI].length;
      if (strat.pick === 'largest' ? a > b : a < b) bestI = i;
    }
    return bestI;
  }

  // After packing, swap each board to the cheapest (or shortest) stock that still holds its pieces.
  function downsize1D(res, stocks, kerf, trim, usable) {
    const counts = stocks.map(s => s.qty);
    res.boards.forEach(b => counts[b.stockIndex]--);
    const priced = hasAllPrices(stocks);
    // Biggest boards first so they get first pick
    const order = res.boards.slice().sort((a, b) => b.used - a.used);
    for (const b of order) {
      const need = b.used - kerf; // last kerf not needed
      let bestI = b.stockIndex;
      for (let i = 0; i < stocks.length; i++) {
        if (i === b.stockIndex || counts[i] <= 0) continue;
        if (usable(stocks[i]) + EPS < need) continue;
        const cur = stocks[bestI];
        const cand = stocks[i];
        const cheaper = priced ? cand.price < cur.price - EPS : cand.length < cur.length - EPS;
        if (cheaper) bestI = i;
      }
      if (bestI !== b.stockIndex) {
        counts[b.stockIndex]++;
        counts[bestI]--;
        b.stockIndex = bestI;
      }
    }
  }

  function finalize1D(res, stocks, opts) {
    const kerf = opts.kerf || 0, trim = opts.trim || 0;
    const minOff = opts.minOffcut || 0;
    let totalStock = 0, totalUsed = 0, cost = 0;
    res.boards.forEach((b, i) => {
      const s = stocks[b.stockIndex];
      b.stock = s;
      b.number = i + 1;
      const partsLen = b.pieces.reduce((t, x) => t + x.piece.length, 0);
      const consumed = trim + b.used; // includes kerf after each piece
      // Material left after the last cut's kerf, before the end trim
      b.remainder = Math.max(0, s.length - trim - consumed);
      b.offcut = b.remainder >= minOff && b.remainder > EPS ? b.remainder : 0;
      totalStock += s.length;
      totalUsed += partsLen;
      cost += s.price || 0;
    });
    res.totalStock = totalStock;
    res.totalUsed = totalUsed;
    res.wastePct = totalStock ? (1 - totalUsed / totalStock) * 100 : 0;
    res.cost = cost;
    res.priced = hasAllPrices(stocks);
    res.count = res.boards.length;
    res.largestOffcut = res.boards.reduce((m, b) => Math.max(m, b.offcut), 0);
    res.purchase = summarizePurchase(res.boards, stocks);
  }

  // ---------- 2D (sheets, guillotine) ----------
  // stocks: [{name, length, width, qty, price}]  (length = long side as entered, width = other side)
  // cuts:   [{label, length, width, qty, rotate}]
  function optimize2D(stocks, cuts, opts) {
    const kerf = opts.kerf || 0, trim = opts.trim || 0;
    const base = expandPieces(cuts);
    const sorts = {
      area: (a, b) => b.length * b.width - a.length * a.width,
      longest: (a, b) => Math.max(b.length, b.width) - Math.max(a.length, a.width),
      perimeter: (a, b) => (b.length + b.width) - (a.length + a.width),
      width: (a, b) => Math.min(b.length, b.width) - Math.min(a.length, a.width),
    };
    const splits = ['shorterLeftover', 'longerLeftover', 'horizontal', 'vertical'];
    const strategies = [];
    stocks.forEach((_, i) => strategies.push({ pick: 'only', index: i }));
    strategies.push({ pick: 'smallest' });
    strategies.push({ pick: 'largest' });

    let best = null;
    for (const sk of Object.keys(sorts)) {
      const pieces = base.slice().sort(sorts[sk]);
      for (const split of splits) {
        for (const strat of strategies) {
          const res = run2D(pieces, stocks, kerf, trim, split, strat);
          finalize2D(res, stocks, opts);
          if (!best || better(res, best)) best = res;
        }
      }
    }
    return best;
  }

  function run2D(pieces, stocks, kerf, trim, split, strat) {
    const remainingQty = stocks.map(s => s.qty);
    const sheets = [];
    const unplaced = [];
    for (const p of pieces) {
      let placed = false;
      let bestFit = null;
      for (const sh of sheets) {
        const f = findFit(sh.free, p);
        if (f && (!bestFit || f.score < bestFit.score)) bestFit = Object.assign(f, { sheet: sh });
      }
      if (bestFit) {
        place(bestFit.sheet, bestFit, p, kerf, split);
        placed = true;
      } else {
        const si = chooseStock2D(stocks, remainingQty, p, trim, strat);
        if (si >= 0) {
          remainingQty[si]--;
          const s = stocks[si];
          const sh = {
            stockIndex: si, placements: [],
            free: [{ x: trim, y: trim, w: s.length - 2 * trim, h: s.width - 2 * trim }],
          };
          sheets.push(sh);
          const f = findFit(sh.free, p);
          if (f) { place(sh, f, p, kerf, split); placed = true; }
        }
      }
      if (!placed) unplaced.push(p);
    }
    return { kind: 'sheet', boards: sheets, unplaced };
  }

  function orientations(p) {
    const o = [{ w: p.length, h: p.width, rotated: false }];
    if (p.rotate && Math.abs(p.length - p.width) > EPS) o.push({ w: p.width, h: p.length, rotated: true });
    return o;
  }

  // Best-area-fit, tie-break on short side leftover
  function findFit(free, p) {
    let best = null;
    for (let i = 0; i < free.length; i++) {
      const r = free[i];
      for (const o of orientations(p)) {
        if (o.w <= r.w + EPS && o.h <= r.h + EPS) {
          const areaLeft = r.w * r.h - o.w * o.h;
          const shortLeft = Math.min(r.w - o.w, r.h - o.h);
          const score = areaLeft * 1e3 + shortLeft;
          if (!best || score < best.score) best = { rectIndex: i, o, score };
        }
      }
    }
    return best;
  }

  function place(sheet, fit, p, kerf, split) {
    const r = sheet.free[fit.rectIndex];
    const { w, h, rotated } = fit.o;
    sheet.placements.push({ piece: p, x: r.x, y: r.y, w, h, rotated });
    const ow = Math.min(w + kerf, r.w); // occupied incl. kerf, clipped at rect edge
    const oh = Math.min(h + kerf, r.h);
    const leftW = r.w - ow, leftH = r.h - oh;
    let horizontal; // true = full-width cut below the piece first
    switch (split) {
      case 'horizontal': horizontal = true; break;
      case 'vertical': horizontal = false; break;
      case 'longerLeftover': horizontal = leftW <= leftH; break;
      default: horizontal = leftW > leftH; // shorterLeftover
    }
    const add = [];
    if (horizontal) {
      add.push({ x: r.x + ow, y: r.y, w: leftW, h: oh });          // right of piece, piece height
      add.push({ x: r.x, y: r.y + oh, w: r.w, h: leftH });          // full width below
    } else {
      add.push({ x: r.x + ow, y: r.y, w: leftW, h: r.h });          // full height right
      add.push({ x: r.x, y: r.y + oh, w: ow, h: leftH });           // below piece, piece width
    }
    sheet.free.splice(fit.rectIndex, 1);
    add.forEach(f => { if (f.w > EPS && f.h > EPS) sheet.free.push(f); });
  }

  function chooseStock2D(stocks, remainingQty, p, trim, strat) {
    const fits = i => {
      const s = stocks[i];
      const W = s.length - 2 * trim, H = s.width - 2 * trim;
      return remainingQty[i] > 0 && orientations(p).some(o => o.w <= W + EPS && o.h <= H + EPS);
    };
    if (strat.pick === 'only' && fits(strat.index)) return strat.index;
    let bestI = -1;
    for (let i = 0; i < stocks.length; i++) {
      if (!fits(i)) continue;
      if (bestI < 0) { bestI = i; continue; }
      const a = stocks[i].length * stocks[i].width, b = stocks[bestI].length * stocks[bestI].width;
      if (strat.pick === 'largest' ? a > b : a < b) bestI = i;
    }
    return bestI;
  }

  function finalize2D(res, stocks, opts) {
    const minOff = opts.minOffcut || 0;
    let totalStock = 0, totalUsed = 0, cost = 0, largest = 0;
    res.boards.forEach((sh, i) => {
      const s = stocks[sh.stockIndex];
      sh.stock = s;
      sh.number = i + 1;
      totalStock += s.length * s.width;
      totalUsed += sh.placements.reduce((t, pl) => t + pl.w * pl.h, 0);
      cost += s.price || 0;
      sh.offcuts = sh.free
        .filter(f => Math.min(f.w, f.h) >= minOff && f.w > EPS && f.h > EPS)
        .sort((a, b) => b.w * b.h - a.w * a.h);
      sh.free.forEach(f => { largest = Math.max(largest, f.w * f.h); });
    });
    res.totalStock = totalStock;
    res.totalUsed = totalUsed;
    res.wastePct = totalStock ? (1 - totalUsed / totalStock) * 100 : 0;
    res.cost = cost;
    res.priced = hasAllPrices(stocks);
    res.count = res.boards.length;
    res.largestOffcut = largest;
    res.purchase = summarizePurchase(res.boards, stocks);
  }

  // ---------- Shared ----------

  function summarizePurchase(boards, stocks) {
    const counts = stocks.map(() => 0);
    boards.forEach(b => counts[b.stockIndex]++);
    return stocks.map((s, i) => ({ stock: s, count: counts[i], cost: counts[i] * (s.price || 0) }))
      .filter(x => x.count > 0);
  }

  // Lower is better: unplaced pieces, then cost (if priced) or stock used, then count, then bigger offcut.
  function better(a, b) {
    if (a.unplaced.length !== b.unplaced.length) return a.unplaced.length < b.unplaced.length;
    if (a.priced && b.priced && Math.abs(a.cost - b.cost) > EPS) return a.cost < b.cost;
    if (Math.abs(a.totalStock - b.totalStock) > EPS) return a.totalStock < b.totalStock;
    if (a.count !== b.count) return a.count < b.count;
    return a.largestOffcut > b.largestOffcut + EPS;
  }

  // ---------- Trim / baseboard ----------
  // Turns trim "runs" into a 1D cut list.
  // rows: [{type: 'wall'|'door'|'window', label, length, height, qty}]
  //   wall:   one run of `length` (spliced if longer than the longest stock)
  //   door:   casing legs 2 x (height + casingWidth) and a head (length + 2 x casingWidth)
  //   window: 2 x (height + 2 x casingWidth) and 2 x (length + 2 x casingWidth)
  // opts: {allowance (added to every piece), casingWidth, maxPiece (longest usable stock length)}
  function expandTrim(rows, opts) {
    const allow = opts.allowance || 0, cw = opts.casingWidth || 0, maxPiece = opts.maxPiece;
    const cuts = [];
    let splices = 0;
    const add = (label, len, qty) => {
      const parts = splitRun(len, maxPiece - allow);
      if (parts.length > 1) splices += (parts.length - 1) * qty;
      parts.forEach((p, i) => cuts.push({
        label: parts.length > 1 ? `${label} (${i + 1}/${parts.length})` : label,
        length: p + allow, qty,
      }));
    };
    rows.forEach(r => {
      const q = r.qty || 1;
      if (r.type === 'door') {
        add(r.label + ' leg', r.height + cw, 2 * q);
        add(r.label + ' head', r.length + 2 * cw, q);
      } else if (r.type === 'window') {
        add(r.label + ' side', r.height + 2 * cw, 2 * q);
        add(r.label + ' top/bottom', r.length + 2 * cw, 2 * q);
      } else {
        add(r.label, r.length, q);
      }
    });
    return { cuts, splices };
  }

  // Split a run into pieces no longer than maxLen: full-length pieces plus the remainder.
  // If the remainder would be a short stub (< 1/4 of maxLen), the last two pieces are evened out.
  function splitRun(len, maxLen) {
    if (!(maxLen > 0) || len <= maxLen + EPS) return [len];
    const n = Math.ceil(len / maxLen - EPS);
    const parts = Array(n - 1).fill(maxLen);
    let rest = len - maxLen * (n - 1);
    if (rest < maxLen / 4) {
      const even = (maxLen + rest) / 2;
      parts[n - 2] = even;
      rest = even;
    }
    parts.push(rest);
    return parts;
  }

  // Evenly space balusters between two posts. span = clear distance between post faces.
  // Uses the fewest balusters that keep every gap (including the ones at the posts) <= maxGap.
  function spaceBalusters(o) {
    const span = o && o.span, width = o && o.width, maxGap = o && o.maxGap;
    if (!(span > 0) || !(width > 0) || !(maxGap > 0)) return null;
    const n = Math.max(0, Math.ceil((span - maxGap) / (width + maxGap) - EPS));
    const gap = (span - n * width) / (n + 1);
    const marks = [];
    for (let i = 0; i < n; i++) { const edge = gap + i * (width + gap); marks.push({ edge, center: edge + width / 2 }); }
    return { n, gap, onCenter: width + gap, marks };
  }

  // Stair balusters stand plumb, so the clear gap between two of them is measured level
  // (square to the balusters), not along the sloped rail. Lay out on the level run, then
  // scale by 1/cos(angle) to get distances along the rail.
  // mode 'even': spread evenly across the level span between posts.
  // mode 'tread': perTread balusters on each tread, centered in equal slots.
  function stairBalusters(o) {
    const rise = o && o.rise, run = o && o.run, width = o && o.width, maxGap = o && o.maxGap;
    if (!(rise > 0) || !(run > 0) || !(width > 0) || !(maxGap > 0)) return null;
    const angle = Math.atan2(rise, run), slope = 1 / Math.cos(angle);
    const deg = angle * 180 / Math.PI;
    if (o.mode === 'tread') {
      const k = Math.floor(o.perTread), treads = Math.floor(o.treads);
      if (!(k >= 1) || !(treads >= 1)) return null;
      const oc = run / k, gap = oc - width;
      if (!(gap > 0)) return null;
      const marks = [];
      for (let j = 0; j < k; j++) { const center = oc * (j + 0.5); marks.push({ edge: center - width / 2, center }); }
      // Fewest per tread that keeps the gap at or under the max.
      const minPerTread = Math.max(1, Math.ceil(run / (maxGap + width) - EPS));
      // Every baluster's left edge, measured level from the face of the first riser (u = 0),
      // increasing up the stair. Tread i (1-based) runs from (i-1)*run to i*run.
      let pos = [];
      for (let t = 0; t < treads; t++) marks.forEach(m => pos.push(t * run + m.edge));
      // Newel posts. bottom/top: { mode, dist }. Bottom 'floor': post face is dist in front of
      // the first riser; 'tread': post face is dist onto the first tread. Top 'landing': post
      // face is dist past the top riser; 'tread': dist back onto the last tread.
      const top = treads * run, b = o.bottom || {}, tp = o.top || {};
      const bd = b.dist > 0 ? b.dist : 0, td = tp.dist > 0 ? tp.dist : 0;
      const bFace = b.mode === 'floor' ? -bd : b.mode === 'tread' ? bd : null;
      const tFace = tp.mode === 'landing' ? top + td : tp.mode === 'tread' ? top - td : null;
      if (bFace !== null && tFace !== null && !(tFace - bFace > width)) return null;
      let removed = 0;
      pos = pos.filter(x => {
        const keep = (bFace === null || x >= bFace - EPS) && (tFace === null || x + width <= tFace + EPS);
        if (!keep) removed++;
        return keep;
      });
      // Fill any opening at a post that is wider than the max gap with evenly spaced extras.
      const fill = (from, to) => {
        const r = spaceBalusters({ span: to - from, width, maxGap });
        return r ? r.marks.map(m => from + m.edge) : [];
      };
      const added = [];
      if (bFace !== null) {
        const to = pos.length ? pos[0] : (tFace !== null ? tFace : top);
        added.push(...fill(bFace, to));
      }
      if (tFace !== null) {
        const from = pos.length ? pos[pos.length - 1] + width : (bFace !== null ? null : 0);
        if (from !== null) added.push(...fill(from, tFace));
      }
      pos = pos.concat(added).sort((x, y) => x - y);
      const bottomGap = bFace !== null && pos.length ? pos[0] - bFace : null;
      const topGap = tFace !== null && pos.length ? tFace - pos[pos.length - 1] - width : null;
      // Balusters on the first and last tread, measured level from each post face.
      const nearBottom = bFace === null ? [] : pos.filter(x => x < run).map(x => x - bFace);
      const nearTop = tFace === null ? [] : pos.filter(x => x + width > top - run).map(x => tFace - x - width).reverse();
      return { mode: 'tread', deg, slope, n: pos.length, perTread: k, gap, onCenter: oc, railGap: gap * slope,
        railOnCenter: oc * slope, ok: gap <= maxGap + EPS, minPerTread, marks,
        railMarks: marks.map(m => ({ edge: m.edge * slope, center: m.center * slope })),
        pos, bFace, tFace, removed, added: added.length, bottomGap, topGap, nearBottom, nearTop };
    }
    const span = o.span;
    const r = spaceBalusters({ span, width, maxGap });
    if (!r) return null;
    return Object.assign(r, { mode: 'even', deg, slope, ok: true, railSpan: span * slope, railGap: r.gap * slope,
      railOnCenter: r.onCenter * slope, railMarks: r.marks.map(m => ({ edge: m.edge * slope, center: m.center * slope })) });
  }

  const api = { stairBalusters, spaceBalusters, parseLength, formatLength, formatFraction, evalLengthExpr, divideEvenly, optimize1D, optimize2D, expandTrim, splitRun, toInches, fromInchesTo };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CutOptimizer = api;
})(typeof window !== 'undefined' ? window : this);
