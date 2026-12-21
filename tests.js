/* Optimizer tests. Runs in the browser (test.html) or Node: `node tests.js` */
(function (root) {
  function runTests(O) {
    const results = [];
    const t = (name, fn) => {
      try { fn(); results.push({ name, ok: true }); }
      catch (e) { results.push({ name, ok: false, msg: e.message }); }
    };
    const eq = (a, b, m) => { if (Math.abs(a - b) > 1e-6) throw new Error(`${m || ''} expected ${b}, got ${a}`); };
    const ok = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
    const P = s => O.parseLength(s, 'imperial');

    t('parse plain inches', () => eq(P('87.5'), 87.5));
    t('parse feet + fraction inches', () => eq(P('7\' 3-1/2"'), 87.5));
    t('parse feet only', () => eq(P("8'"), 96));
    t('parse mixed number', () => eq(P('22 1/2'), 22.5));
    t('parse fraction', () => eq(P('3/4'), 0.75));
    t('parse ft word', () => eq(P('8ft'), 96));
    t('parse garbage is NaN', () => ok(isNaN(P('abc'))));
    t('format', () => ok(O.formatLength(87.5, 'imperial') === '7\' 3-1/2"', O.formatLength(87.5, 'imperial')));
    t('cm: parse and format', () => { eq(O.parseLength('244', 'cm'), 244); ok(O.formatLength(243.84, 'cm') === '243.8 cm'); });
    t('cm: mm suffix converts', () => eq(O.parseLength('25 mm', 'cm'), 2.5));
    t('mm: cm suffix converts', () => eq(O.parseLength('2.5cm', 'metric'), 25));
    t('units round trip 96in', () => { eq(O.fromInchesTo(96, 'cm'), 243.84); eq(O.toInches(243.84, 'cm'), 96); eq(O.toInches(2438.4, 'metric'), 96); });
    const E = O.evalLengthExpr;
    t('calc: 3/4 + 1/8', () => eq(E('3/4 + 1/8'), 0.875));
    t('calc: ft-in minus mixed', () => eq(E('7\' 3-1/2" - 1-5/8'), 85.875));
    t('calc: spaced slash is division', () => eq(E('3 / 4'), 0.75));
    t('calc: parens and precedence', () => eq(E('(10 + 2) * 1/2'), 6));
    t('calc: 1 - 5/8 is subtraction', () => eq(E('1 - 5/8'), 0.375));
    t('calc: unary minus', () => eq(E('-3/4 + 1'), 0.25));
    t('calc: divide by zero is NaN', () => ok(isNaN(E('5 / 0'))));
    t('calc: garbage is NaN', () => ok(isNaN(E('3 +')) && isNaN(E('abc'))));
    t('calc metric: bare mm', () => eq(E('100 + 50', 'metric'), 150 / 25.4));
    t('calc cm: bare cm', () => eq(E('10', 'cm'), 10 / 2.54));
    t('calc cm: explicit feet', () => eq(E("8'", 'cm'), 96));
    t('calc: mm and cm', () => { eq(E('25.4mm'), 1); eq(E('2.54 cm + 1'), 2); });
    t('balusters: 36" span, 1-1/2 wide, 4" max', () => {
      const r = O.spaceBalusters({ span: 36, width: 1.5, maxGap: 4 });
      eq(r.n, 6); eq(r.gap, 27 / 7); eq(r.marks[0].edge, 27 / 7);
      const last = r.marks[r.n - 1]; eq(last.edge + 1.5 + r.gap, 36);
    });
    t('balusters: gap never over max and n is minimal', () => {
      for (let span = 5; span <= 200; span += 0.25) {
        const r = O.spaceBalusters({ span, width: 1.5, maxGap: 4 });
        ok(r.gap <= 4 + 1e-9, 'gap at ' + span);
        if (r.n > 0) ok((span - (r.n - 1) * 1.5) / r.n > 4 - 1e-9, 'one fewer would fit at ' + span);
      }
    });
    t('balusters: span under max gap needs none', () => eq(O.spaceBalusters({ span: 3, width: 1.5, maxGap: 4 }).n, 0));
    t('stair: even layout is level, rail marks scale by slope', () => {
      const r = O.stairBalusters({ mode: 'even', rise: 7, run: 11, span: 36, width: 1.5, maxGap: 4 });
      eq(r.n, 6); eq(r.gap, 27 / 7); eq(r.deg, Math.atan(7 / 11) * 180 / Math.PI);
      eq(r.railGap, r.gap * Math.hypot(7, 11) / 11); eq(r.railSpan, 36 * Math.hypot(7, 11) / 11);
    });
    t('stair: per tread', () => {
      const r = O.stairBalusters({ mode: 'tread', rise: 7, run: 10, treads: 4, perTread: 2, width: 1.5, maxGap: 4 });
      eq(r.n, 8); eq(r.gap, 3.5); eq(r.marks[0].center, 2.5); eq(r.marks[1].center, 7.5); ok(r.ok); eq(r.minPerTread, 2);
      ok(!O.stairBalusters({ mode: 'tread', rise: 7, run: 11, treads: 4, perTread: 2, width: 1.5, maxGap: 3.5 }).ok);
    });
    t('stair: bottom newel on first tread drops covered balusters and fills the gap', () => {
      const base = { mode: 'tread', rise: 7, run: 10, treads: 4, perTread: 2, width: 1.5, maxGap: 4 };
      const r = O.stairBalusters(Object.assign({}, base, { bottom: { mode: 'tread', dist: 3 } }));
      // Slots at 1.75 and 6.75 on tread 1: the first is covered by the post (face at 3).
      eq(r.removed, 1); eq(r.pos[0], 6.75); eq(r.bottomGap, 3.75); eq(r.n, 7);
      const f = O.stairBalusters(Object.assign({}, base, { bottom: { mode: 'floor', dist: 6 } }));
      // Post face 6" in front of the riser leaves 7.75" to the first baluster: one extra fills it.
      eq(f.added, 1); ok(f.bottomGap <= 4); eq(f.n, 9);
    });
    t('stair: top newel', () => {
      const base = { mode: 'tread', rise: 7, run: 10, treads: 4, perTread: 2, width: 1.5, maxGap: 4 };
      const r = O.stairBalusters(Object.assign({}, base, { top: { mode: 'landing', dist: 0 } }));
      eq(r.topGap, 1.75); eq(r.n, 8);
      const t2 = O.stairBalusters(Object.assign({}, base, { top: { mode: 'tread', dist: 4 } }));
      eq(t2.removed, 1); eq(t2.topGap, 36 - 31.75 - 1.5 + 0); eq(t2.n, 7);
      // Every gap along the stair stays within the max.
      const all = O.stairBalusters(Object.assign({}, base, { bottom: { mode: 'floor', dist: 9 }, top: { mode: 'landing', dist: 8 } }));
      const edges = [all.bFace - 0].concat(all.pos.flatMap(x => [x, x + 1.5])).concat([all.tFace]);
      for (let i = 0; i < edges.length; i += 2) ok(edges[i + 1] - edges[i] <= 4 + 1e-9, 'gap ' + i);
    });
    t('balusters: bad input is null', () => ok(O.spaceBalusters({ span: NaN, width: 1.5, maxGap: 4 }) === null));
    t('parse negative fraction', () => eq(P('-3/4'), -0.75));
    t('formatFraction 1/32', () => ok(O.formatFraction(0.1, 32) === '3/32"', O.formatFraction(0.1, 32)));
    t('formatFraction inches only', () => ok(O.formatFraction(87.5, 16) === '87-1/2"'));
    t('divideEvenly 96 / 7', () => { const d = O.divideEvenly(96, 7); eq(d.piece, 96 / 7); eq(d.marks.length, 6); ok(O.formatFraction(d.piece, 32) === '13-23/32"'); });
    t('format whole feet', () => ok(O.formatLength(96, 'imperial') === "8'"));

    t('1D: 3x60 + 3x36 on 96" (no kerf) = 3 boards', () => {
      const r = O.optimize1D([{ name: '8ft', length: 96, qty: Infinity, price: 0 }],
        [{ label: 'A', length: 60, qty: 3 }, { label: 'B', length: 36, qty: 3 }], { kerf: 0 });
      eq(r.count, 3, 'boards'); eq(r.unplaced.length, 0, 'unplaced');
    });

    t('1D: kerf prevents 60+36 in 96"', () => {
      const r = O.optimize1D([{ name: '8ft', length: 96, qty: Infinity, price: 0 }],
        [{ label: 'A', length: 60, qty: 1 }, { label: 'B', length: 36, qty: 1 }], { kerf: 0.125 });
      eq(r.count, 2, 'boards');
    });

    t('1D: 48+47.875 fits 96" with 1/8 kerf', () => {
      const r = O.optimize1D([{ name: '8ft', length: 96, qty: Infinity, price: 0 }],
        [{ label: 'A', length: 48, qty: 1 }, { label: 'B', length: 47.875, qty: 1 }], { kerf: 0.125 });
      eq(r.count, 1, 'boards');
    });

    t('1D: picks cheaper stock mix', () => {
      // 2 x 70" cuts: one 12ft ($9) is cheaper than two 8ft ($6 each)
      const r = O.optimize1D([
        { name: '8ft', length: 96, qty: Infinity, price: 6 },
        { name: '12ft', length: 144, qty: Infinity, price: 9 },
      ], [{ label: 'A', length: 70, qty: 2 }], { kerf: 0 });
      eq(r.cost, 9, 'cost');
    });

    t('1D: respects limited qty and reports unplaced', () => {
      const r = O.optimize1D([{ name: '8ft', length: 96, qty: 1, price: 0 }],
        [{ label: 'A', length: 90, qty: 2 }], { kerf: 0 });
      eq(r.count, 1); eq(r.unplaced.length, 1);
    });

    t('1D: no board overfilled', () => {
      const cuts = [{ label: 'a', length: 33, qty: 7 }, { label: 'b', length: 17.5, qty: 9 }, { label: 'c', length: 61, qty: 3 }];
      const r = O.optimize1D([{ name: '8', length: 96, qty: Infinity }, { name: '10', length: 120, qty: Infinity }], cuts, { kerf: 0.125, trim: 0.5 });
      eq(r.unplaced.length, 0);
      r.boards.forEach(b => {
        let end = 0;
        b.pieces.forEach(p => { ok(p.offset >= end - 1e-9, 'overlap'); end = p.offset + p.piece.length + 0.125; });
        ok(end - 0.125 <= b.stock.length - 0.5 + 1e-9, 'overfilled board ' + b.number);
      });
    });

    function checkSheets(r, kerf, trim) {
      r.boards.forEach(sh => {
        const ps = sh.placements;
        ps.forEach(p => {
          ok(p.x >= trim - 1e-9 && p.y >= trim - 1e-9, 'inside trim');
          ok(p.x + p.w <= sh.stock.length - trim + 1e-9, 'past right edge');
          ok(p.y + p.h <= sh.stock.width - trim + 1e-9, 'past bottom edge');
        });
        for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
          const a = ps[i], b = ps[j];
          const sep = a.x + a.w + kerf <= b.x + 1e-9 || b.x + b.w + kerf <= a.x + 1e-9 ||
            a.y + a.h + kerf <= b.y + 1e-9 || b.y + b.h + kerf <= a.y + 1e-9;
          ok(sep, `pieces overlap on sheet ${sh.number}`);
        }
      });
    }

    t('2D: four 24x48 on a 4x8 sheet = 1 sheet', () => {
      const r = O.optimize2D([{ name: '4x8', length: 96, width: 48, qty: Infinity }],
        [{ label: 'p', length: 48, width: 24, qty: 4, rotate: true }], { kerf: 0 });
      eq(r.count, 1); eq(r.unplaced.length, 0); checkSheets(r, 0, 0);
    });

    t('2D: rotation needed and honored', () => {
      // 48 x 90 piece only fits if rotated
      const r1 = O.optimize2D([{ name: '4x8', length: 96, width: 48, qty: Infinity }],
        [{ label: 'p', length: 48, width: 90, qty: 1, rotate: true }], { kerf: 0 });
      eq(r1.unplaced.length, 0, 'rotate allowed');
      const r2 = O.optimize2D([{ name: '4x8', length: 96, width: 48, qty: Infinity }],
        [{ label: 'p', length: 48, width: 90, qty: 1, rotate: false }], { kerf: 0 });
      eq(r2.unplaced.length, 1, 'rotate not allowed');
    });

    t('2D: mixed pieces, kerf, trim: no overlaps', () => {
      const cuts = [
        { label: 'a', length: 30, width: 20, qty: 6, rotate: true },
        { label: 'b', length: 15.5, width: 11.25, qty: 10, rotate: false },
        { label: 'c', length: 60, width: 23.75, qty: 3, rotate: true },
      ];
      const r = O.optimize2D([{ name: '4x8', length: 96, width: 48, qty: Infinity }], cuts, { kerf: 0.125, trim: 0.25 });
      eq(r.unplaced.length, 0); checkSheets(r, 0.125, 0.25);
      ok(r.count <= 3, 'expected ≤3 sheets, got ' + r.count);
    });

    t('trim: run shorter than stock is not split', () => eq(O.splitRun(100, 144).length, 1));
    t('trim: long run splits into full + remainder', () => {
      const p = O.splitRun(300, 144); eq(p.length, 3); eq(p.reduce((a, b) => a + b, 0), 300);
      ok(p.every(x => x <= 144), 'piece too long');
    });
    t('trim: short stub is evened out', () => {
      const p = O.splitRun(150, 144); eq(p.length, 2); eq(p[0], 75); eq(p[1], 75);
    });
    t('trim: door casing = 2 legs + head with casing width', () => {
      const r = O.expandTrim([{ type: 'door', label: 'D', length: 36, height: 80, qty: 1 }], { allowance: 0, casingWidth: 2.5, maxPiece: 192 });
      const leg = r.cuts.find(c => c.label === 'D leg'), head = r.cuts.find(c => c.label === 'D head');
      eq(leg.length, 82.5); eq(leg.qty, 2); eq(head.length, 41); eq(head.qty, 1);
    });
    t('trim: window casing = 4 sides', () => {
      const r = O.expandTrim([{ type: 'window', label: 'W', length: 48, height: 36, qty: 1 }], { allowance: 1, casingWidth: 2, maxPiece: 192 });
      eq(r.cuts.reduce((t, c) => t + c.qty, 0), 4); eq(r.cuts[0].length, 41); eq(r.cuts[1].length, 53);
    });
    t('trim: 2 x 15ft walls with 16ft stock = 2 boards; 1 splice for a 20ft wall', () => {
      const stock = [{ name: '16', length: 192, qty: Infinity }];
      let e = O.expandTrim([{ type: 'wall', label: 'A', length: 180, qty: 2 }], { allowance: 0, maxPiece: 192 });
      eq(O.optimize1D(stock, e.cuts, { kerf: 0.125 }).count, 2);
      e = O.expandTrim([{ type: 'wall', label: 'B', length: 240, qty: 1 }], { allowance: 0, maxPiece: 192 });
      eq(e.splices, 1); eq(O.optimize1D(stock, e.cuts, { kerf: 0.125 }).count, 2);
    });

    return results;
  }

  if (typeof module !== 'undefined' && module.exports) {
    const O = require('./optimizer.js');
    const res = runTests(O);
    res.forEach(r => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.msg ? ' -- ' + r.msg : '')));
    const failed = res.filter(r => !r.ok).length;
    console.log(`${res.length - failed}/${res.length} passed`);
    process.exitCode = failed ? 1 : 0;
  } else {
    root.runTests = runTests;
  }
})(typeof window !== 'undefined' ? window : this);
