/* Companion figures. Plain JavaScript and SVG, with no outside libraries.
 *
 * In a chapter, a figure is a div with class "companion-figure" and data-figure="name" that
 * holds a still image. This script replaces the image with the live drawing in FIGURES[name].
 * The PDF, and any browser without JavaScript, keeps the image.
 *
 * Each figure keeps its model (the arithmetic) apart from its drawing. The models are exposed
 * as window.CompanionFigures.models so tests can check them against the numbers in the text.
 */
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const STATIC = /[?&]cf-static\b/.test(location.search);

  // ---------- small helpers ----------
  const put = (e, a, kids) => {
    for (const k in a || {}) if (a[k] !== null && a[k] !== undefined) e.setAttribute(k, a[k]);
    for (const c of [].concat(kids === undefined ? [] : kids)) e.append(c);
    return e;
  };
  const h = (tag, a, kids) => put(document.createElement(tag), a, kids);
  const s = (tag, a, kids) => put(document.createElementNS(NS, tag), a, kids);
  const text = (x, y, str, cls, anchor) => s('text', { x, y, class: cls, 'text-anchor': anchor || 'start' }, str);
  const line = (x1, y1, x2, y2, stroke, w, extra) => s('line', Object.assign({ x1, y1, x2, y2, stroke, 'stroke-width': w || 1 }, extra));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const usd = (v, d) => (v < 0 ? '\u2212' : '') + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  const signed = (v) => (v > 0 ? '+' : v < 0 ? '\u2212' : '') + Math.abs(v).toLocaleString('en-US');
  const percent = (v) => (Math.abs(v * 100 - Math.round(v * 100)) < 1e-9 ? Math.round(v * 100) : (v * 100).toFixed(2)) + '%';
  const word = (n) => ['no', 'one', 'two', 'three', 'four', 'five', 'six'][n];
  const path = (pts) => pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(2) + ' ' + p[1].toFixed(2)).join('');

  let uid = 0;
  const slider = (o) => {
    const id = 'cf-in-' + (++uid);
    const out = h('output', { for: id });
    const input = h('input', { type: 'range', id, min: o.min, max: o.max, step: o.step });
    input.value = o.value;
    const show = () => { const t = o.format(+input.value); out.textContent = t; input.setAttribute('aria-valuetext', t); };
    input.addEventListener('input', () => { show(); o.change(+input.value); });
    show();
    return { node: h('div', { class: 'cf-control' }, [h('label', { for: id }, [o.label, out]), input]), set: (v) => { input.value = v; show(); } };
  };
  const steps = (label, names, start, change) => {
    const buttons = names.map((n, i) => {
      const b = h('button', { type: 'button', 'aria-pressed': String(i === start) }, n);
      b.addEventListener('click', () => { buttons.forEach((x, j) => x.setAttribute('aria-pressed', String(i === j))); change(i); });
      return b;
    });
    return h('div', { class: 'cf-steps', role: 'group', 'aria-label': label }, buttons);
  };
  // A menu, for a choice with too many options to show as buttons on a phone. groups: [title, [names]]
  const menu = (label, groups, start, change) => {
    const id = 'cf-in-' + (++uid), pick = h('select', { id });
    let n = 0;
    groups.forEach(([title, names]) => pick.append(h('optgroup', { label: title }, names.map((t) => h('option', { value: n++ }, t)))));
    pick.value = start;
    pick.addEventListener('change', () => change(+pick.value));
    return h('div', { class: 'cf-control' }, [h('label', { for: id }, label), pick]);
  };
  // Buttons with a visible label, for a figure that has more than one set of choices
  const choices = (label, names, start, change) => h('div', { class: 'cf-control' }, [h('span', { class: 'cf-label', 'aria-hidden': 'true' }, label), steps(label, names, start, change)]);
  // Drag anywhere on the drawing to move a control. pick() gets the position as a share of the width.
  // The slider does the same job from the keyboard.
  const drag = (plot, pick) => {
    let held = false;
    const move = (e) => { const svg = plot.querySelector('svg'); if (svg) { const box = svg.getBoundingClientRect(); pick((e.clientX - box.left) / box.width); } };
    plot.addEventListener('pointerdown', (e) => { if (!e.target.closest('svg')) return; held = true; plot.setPointerCapture(e.pointerId); move(e); });
    plot.addEventListener('pointermove', (e) => { if (held) move(e); });
    for (const n of ['pointerup', 'pointercancel']) plot.addEventListener(n, () => { held = false; });
  };
  const legend = (items) => h('ul', { class: 'cf-legend' }, items.map(([cls, color, label]) =>
    h('li', {}, [h('span', { class: 'cf-key ' + cls, style: color && 'background:' + color, 'aria-hidden': 'true' }), label])));
  const table = (head, rows) => h('table', {}, [
    h('thead', {}, h('tr', {}, head.map((t) => h('th', { scope: 'col' }, t)))),
    h('tbody', {}, rows.map((r) => h('tr', {}, r.map((t, i) => i ? h('td', {}, t) : h('th', { scope: 'row' }, t))))),
  ]);
  const dataBox = () => {
    const slot = h('div', { class: 'cf-scroll' });
    return { node: h('details', { class: 'cf-data' }, [h('summary', {}, 'Show these numbers in a table'), slot]), set: (t) => slot.replaceChildren(t) };
  };

  // A horizontal arrow with its tip at x2
  const arrow = (x1, x2, y, stroke) => { const d = Math.sign(x2 - x1); return s('g', {}, [line(x1, y, x2 - d * 9, y, stroke, 4), s('path', { d: `M${x2} ${y}l${-d * 12} -7.5v15z`, fill: stroke })]); };

  // Small line drawings, 28 units wide
  const icon = (x, y, k, kids) => s('g', { transform: `translate(${x} ${y}) scale(${k})`, fill: 'none', stroke: 'var(--cf-ink)', 'stroke-width': 2.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, kids);
  const scooter = (x, y, k) => icon(x, y, k, [s('circle', { cx: 5, cy: 23, r: 3.6 }), s('circle', { cx: 23, cy: 23, r: 3.6 }), s('path', { d: 'M8.600 23H19.400L15.500 4M11.500 4H18' })]);
  // One laptop. A broken one carries a cross, and one that has left the market is dashed.
  const laptop = (x, y, k, broken, gone) => {
    const g = icon(x, y, k, [s('path', { d: 'M5 3H23V18H5ZM5 18L1.500 24.500H26.500L23 18' })]);
    if (gone) put(g, { opacity: 0.35, 'stroke-dasharray': '1.500 4' });
    if (broken) g.append(s('path', { d: 'M10.500 7l7 7M17.500 7l-7 7', stroke: 'var(--cf-ask)' }));
    return g;
  };

  // ---------- models ----------
  const lemons = (share) => {
    const m = {
      reliable: { owner: 1000, buyer: 1200 }, repair: { owner: 400, buyer: 600 }, share,
      average: share * 1200 + (1 - share) * 600,
    };
    m.stays = m.average >= m.reliable.owner;
    m.revised = m.stays ? m.average : m.repair.buyer;
    return m;
  };
  const claim = (rate, t, face, due) => (face || 1000) / Math.pow(1 + rate, (due || 2) - t);

  // Chapters 3 and 4 share one enterprise: $660 at the end of Year 1, then $880 or $440, at 10%
  const HIGH = 880, LOW = 440, FIRST = 660, RATE = 0.10;
  const expected = (p) => (p * HIGH + (1 - p) * LOW) / (1 + RATE); // value one year before the Year 2 receipt
  const news = () => {
    const before = expected(0.5), open = (FIRST + before) / (1 + RATE), normal = open * RATE;
    const state = (p) => ({ after: expected(p), news: expected(p) - before, income: normal + expected(p) - before });
    return { open, normal, payout: FIRST, before, high: state(1), low: state(0) };
  };
  const risky = (chance, rate) => {
    const of = (cash) => ({ cash, value: claim(rate, 0, cash) || 0 }), a = of(1000), b = { cash: 1000 * (1 - chance), value: a.value * (1 - chance) };
    return { a, b, cashGap: a.cash - b.cash, valueGap: a.value - b.value };
  };
  // Of 100 cases, `high` have high demand. The report is favorable in 80% of high cases and 20% of low ones.
  const cases = (high) => {
    const hf = Math.round(high * 0.8), lf = Math.round((100 - high) * 0.2);
    const pool = (hi, lo) => ({ high: hi, low: lo, all: hi + lo, share: hi / (hi + lo) });
    return { all: pool(high, 100 - high), fav: pool(hf, lf), unf: pool(high - hf, 100 - high - lf) };
  };
  // Buy a claim at `price` or pass, with and without the report. Each report comes half the time.
  const decision = (price) => {
    const act = (value) => ({ value, buy: value > price, tie: value === price, gain: Math.max(0, value - price) });
    const near = (v) => Math.round(v * 1e6) / 1e6, m = { price, none: act(near(expected(0.5))), fav: act(near(expected(0.8))), unf: act(near(expected(0.2))) };
    m.worth = 0.5 * m.fav.gain + 0.5 * m.unf.gain - m.none.gain;
    return m;
  };
  // The three worked adjustments. Cash moves in one column; income follows for `months` months.
  const ITEMS = {
    insurance: { cash: 3000, months: 3, paidAt: 0, monthly: 3000 / 3 },
    subscription: { cash: 5000, months: 4, paidAt: 0, monthly: 5000 / 4 },
    interest: { cash: 10000 * 0.06 * 6 / 12, months: 6, paidAt: 6, monthly: 10000 * 0.06 / 12 },
  };
  // at = 0 is the end of December, 5 is the end of May, and 6 is June 1
  const timing = (name, at) => {
    const it = ITEMS[name], done = Math.min(at + 1, it.months);
    return { cash: at >= it.paidAt ? it.cash : 0, months: done, left: it.months - done, income: done * it.monthly };
  };

  // Chapter 2: two certain $660 receipts. Each one is part capital recovered and part income.
  const receipts = () => {
    const mid = claim(RATE, 1, FIRST), open = claim(RATE, 0, FIRST) + claim(RATE, 0, FIRST, 1);
    return { cash: FIRST, open, mid, years: [open - mid, mid].map((capital) => ({ capital, income: FIRST - capital })) };
  };
  // The first receipt has arrived, and the owner takes `paid` of it. No later return is counted.
  const payout = (paid) => {
    const m = receipts(), cash = m.cash - paid, assets = cash + m.mid;
    return { paid, cash, asset: m.mid, assets, equity: m.open + m.years[0].income - paid, income: paid + assets - m.open };
  };
  // Appendix A1. The four dated Day 10 records (E1, C1, D1 and P1) are class work, so they are left out.
  const EVENTS = [
    { name: 'Owners contribute, $8,000', a: [['Cash', 8000]], l: [], e: [['Contributed capital', 8000]], kind: 'Financing', say: 'Owners put $8,000 of cash into Campus Curb. Cash and contributed capital both rise by $8,000. Income does not change.' },
    { name: 'Borrow, $10,000', a: [['Cash', 10000]], l: [['Notes payable', 10000]], e: [], kind: 'Financing', say: 'Campus Curb borrows $10,000. Cash and notes payable both rise by $10,000. Equity and income do not change.' },
    { name: 'Buy equipment, $3,600', a: [['Cash', -3600], ['Equipment', 3600]], l: [], e: [], kind: 'Investing', say: 'Campus Curb pays $3,600 for equipment. One asset falls and another rises, so total assets do not change.' },
    { name: 'Prepay insurance, $3,000', a: [['Cash', -3000], ['Prepaid insurance', 3000]], l: [], e: [], kind: 'Operating', say: 'Campus Curb pays $3,000 for insurance it has not used yet. Cash falls and prepaid insurance rises, so total assets do not change.' },
    { name: 'Buy supplies, $1,200', a: [['Cash', -1200], ['Supplies', 1200]], l: [], e: [], kind: 'Operating', say: 'Campus Curb pays $1,200 for supplies. Cash falls and supplies rise, so total assets do not change.' },
    { name: 'Collect subscription advance, $5,000', a: [['Cash', 5000]], l: [['Unearned revenue', 5000]], e: [], kind: 'Operating', say: 'Subscribers pay $5,000 in advance. Cash rises, and unearned revenue, a liability, rises by the same amount. Equity and income do not change.' },
    { name: 'Insurance used, $1,000', a: [['Prepaid insurance', -1000]], l: [], e: [['From income', -1000]], expense: 1000, say: 'One month of insurance is used. Prepaid insurance falls by $1,000. Expense rises by $1,000, which lowers income and equity. No cash moves.' },
    { name: 'Subscription service provided, $1,250', a: [], l: [['Unearned revenue', -1250]], e: [['From income', 1250]], revenue: 1250, say: 'Campus Curb provides one month of subscription service. Unearned revenue falls by $1,250. Revenue rises by $1,250, which raises income and equity. No cash moves.' },
    { name: 'Interest owed, $50', a: [], l: [['Interest payable', 50]], e: [['From income', -50]], expense: 50, say: 'One month of interest builds up on the loan. Interest payable rises by $50. Expense rises by $50, which lowers income and equity. No cash moves.' },
  ];
  const template = (i) => {
    const e = EVENTS[i], sum = (rows) => rows.reduce((t, r) => t + r[1], 0), revenue = e.revenue || 0, expense = e.expense || 0;
    return Object.assign({}, e, { assets: sum(e.a), liabilities: sum(e.l), equity: sum(e.e), revenue, expense, income: revenue - expense, cash: sum(e.a.filter((r) => r[0] === 'Cash')) });
  };

  // Chapter 9: three-year, $20,000 bond issued at a 6% yield. Amounts are taken just after each coupon.
  const bond = (coupon) => {
    const face = 20000, yld = 0.06, due = 3, cash = face * coupon;
    const owed = (t) => { let v = claim(yld, t, face, due); for (let k = t + 1; k <= due; k++) v += claim(yld, t, cash, k); return v; };
    return { price: owed(0), cash, years: [1, 2, 3].map((t) => ({ open: owed(t - 1), interest: owed(t - 1) * yld, close: owed(t), change: owed(t) - owed(t - 1) })) };
  };
  // Contract X, in millions: debt may not exceed 4.00 times adjusted EBITDA
  const covenant = (debt, earn) => ({ ratio: debt / earn, slack: 4 - debt / earn, limit: 4 * earn, room: 4 * earn - debt, needed: debt / 4 });
  // Chapter 11: Summit Sound Festival. The cost terms hold from zero through 12,000 attendees.
  const CONTRACTS = { A: { fixed: 450000, unit: 125 - 15 }, B: { fixed: 150000, unit: 125 - 45 } };
  const contract = (name, q) => { const c = CONTRACTS[name]; return { fixed: c.fixed, unit: c.unit, profit: q * c.unit - c.fixed, even: Math.ceil(c.fixed / c.unit) }; };
  // Lake Printing, in millions: 8 and 7 before shared costs of 4. Step 0 has no charge, 1 uses revenue and 2 uses floor space.
  const allocation = (step) => {
    const share = [0, 60, 25][step], a = 4 * share / 100, b = step ? 4 - a : 0;
    return { a: { share, charge: a, profit: 8 - a }, b: { share: step ? 100 - share : 0, charge: b, profit: 7 - b }, all: { charge: 4, profit: 8 + 7 - 4 } };
  };
  // Chapter 12, in millions: a division, with and without the 14% project, at a 10% charge
  const measures = (project) => { const profit = 40 + (project ? 7 : 0), assets = 200 + (project ? 50 : 0), charge = assets / 10; return { profit, assets, charge, roi: profit / assets, ri: profit - charge }; };
  // 2,000 units at 3 pounds and $5.00 a pound. Work in cents so the products stay exact.
  const variance = (price, pounds) => {
    const over = Math.round(price * 100) - 500, m = { actual: (500 + over) * pounds / 100, price: over * pounds / 100, usage: (pounds - 6000) * 5 };
    m.total = m.price + m.usage; return m;
  };

  // Chapter 6: Cedar Outfitters. Returns are kept in tenths of a percent so the sums stay exact.
  const EPS = { last: 2.05, forecast: 2.42, actual: 2.30 };
  const car = () => { let sum = 0; return [[-1, 6, 4], [0, -31, -8], [1, 5, 7]].map(([day, stock, market]) => { sum += stock - market; return { day, stock: stock / 10, market: market / 10, ar: (stock - market) / 10, car: sum / 10 }; }); };
  // Chapter 7: Lantern Tutoring, from net income to operating cash
  const cashBridge = () => { let total = 50000; return [6000, -4000, 3000, -1000, 7000].map((change) => { const from = total; total += change; return { change, from, to: total }; }); };
  // 6 units at $10 and 9 at $12 are available, and 10 are sold
  const inventory = (method) => { const cost = 6 * 10 + 9 * 12, unit = cost / 15, cogs = method === 'fifo' ? 6 * 10 + 4 * 12 : 10 * unit; return { cost, unit, cogs, left: cost - cogs }; };
  // Chapter 8: the print shop's press, straight-line over `years`
  const press = (years) => ({ years, annual: (24000 - 4000) / years });
  // Research spending at each year-end, seen at the end of Year 3. A life of 0 means expense at once.
  const cohorts = (life) => {
    const list = [90, 120, 150].map((cost, i) => {
      if (!life) return { cost, left: 0, now: i === 2 ? cost : 0, before: i === 2 ? 0 : cost };
      const age = 2 - i; // years of amortization so far, starting the year after the spending
      return { cost, left: cost * (life - age) / life, now: age ? cost / life : 0, before: Math.max(0, age - 1) * cost / life };
    });
    const sum = (k) => list.reduce((t, c) => t + c[k], 0);
    return { list, left: sum('left'), now: sum('now'), gain: 150 - sum('now') };
  };
  // Chapter 10: invented counts in four intervals of earnings/assets, from −.02 to .02
  const bins = (merged) => { const n = [15, 8, 21, 17]; return merged ? [n[0] + n[1], n[2] + n[3]] : n; };
  const weighted = () => ({ start: 800000, issued: 240000, months: 6, average: 800000 + 240000 * 6 / 12 });
  // Chapter 13, in thousands: 1,500 paid now and five year-end receipts
  const npv = (rate) => { const cash = [-1500, 400, 500, 500, 400, 600], rows = cash.map((c, t) => { const factor = 1 / Math.pow(1 + rate, t); return { cash: c, factor, pv: c * factor }; }); return { rows, npv: rows.reduce((t, r) => t + r.pv, 0) }; };
  // Two-stage project, in millions. strong and weak are launch values at time 1; must and may are at time 0.
  const launch = () => { const r = 1 + RATE, strong = -8 + 16 / r, weak = -8 + 4 / r, must = -4 + (0.5 * strong + 0.5 * weak) / r, may = -4 + (0.5 * Math.max(strong, 0) + 0.5 * Math.max(weak, 0)) / r; return { strong, weak, must, may, adds: may - must }; };

  const FIGURES = {}, ALT = {};

  // ---------- who can see what ----------
  FIGURES.sightlines = (root) => {
    const plot = h('div', { class: 'cf-plot' });
    root.append(plot);
    const person = (x, y, name, sees) => s('g', {}, [
      s('circle', { cx: x, cy: y, r: 11, fill: 'var(--cf-ink-2)' }),
      s('path', { d: `M${x - 19} ${y + 39}v-7a19 17 0 0 1 38 0v7z`, fill: 'var(--cf-ink-2)' }),
      text(x, y + 60, name, 'cf-strong', 'middle'), text(x, y + 79, sees, '', 'middle'),
    ]);
    const storm = (x, y) => s('g', {}, [
      s('path', { d: `M${x - 17} ${y + 6}a9 9 0 0 1 1 -18a13 13 0 0 1 24 -3a10.500 10.500 0 0 1 8 21z`, fill: 'var(--cf-ink-3)' }),
      s('path', { d: `M${x + 1} ${y + 3}l-7 11h6l-3 10l10 -13h-6l4 -8z`, fill: 'var(--cf-cash)', stroke: 'var(--cf-panel)', 'stroke-width': 1.5 }),
    ]);
    const battery = (x, y) => s('g', {}, [
      s('rect', { x: x - 20, y: y - 11, width: 36, height: 22, rx: 3, fill: 'none', stroke: 'var(--cf-ink-3)', 'stroke-width': 3 }),
      s('rect', { x: x + 18, y: y - 5, width: 4, height: 10, rx: 1, fill: 'var(--cf-ink-3)' }),
      s('path', { d: `M${x - 9} ${y - 6}l14 12M${x + 5} ${y - 6}l-14 12`, stroke: 'var(--cf-ask)', 'stroke-width': 3, 'stroke-linecap': 'round', fill: 'none' }),
    ]);
    const wrench = (x, y) => s('g', { transform: `translate(${x} ${y}) rotate(45)` }, [
      s('rect', { x: -4, y: -8, width: 8, height: 30, rx: 4, fill: 'var(--cf-ink-3)' }),
      s('path', { d: 'M-5 -21a11 11 0 1 0 10 0v9h-10z', fill: 'var(--cf-ink-3)' }),
    ]);
    // A line of sight. A blocked one stops at a wall.
    const sight = (x1, y1, x2, y2, open) => {
      if (open) return s('g', {}, [line(x1, y1, x2, y2, 'var(--cf-value)', 3), s('circle', { cx: x2, cy: y2, r: 4.5, fill: 'var(--cf-value)' })]);
      const wx = x1 + (x2 - x1) * 0.7, wy = y1 + (y2 - y1) * 0.7, len = Math.hypot(x2 - x1, y2 - y1), nx = -(y2 - y1) / len * 16, ny = (x2 - x1) / len * 16;
      return s('g', {}, [line(x1, y1, wx, wy, 'var(--cf-ink-3)', 2.5, { 'stroke-dasharray': '4 5' }), line(wx - nx, wy - ny, wx + nx, wy + ny, 'var(--cf-ink)', 4, { 'stroke-linecap': 'round' })]);
    };
    const PANELS = [
      { title: 'Shared uncertainty', fact: 'Will a storm stop deliveries?', icon: storm, left: false, l: 'cannot know', r: 'cannot know', foot: ['Both sides face the same', 'unknown future event.'] },
      { title: 'Hidden information', fact: 'Are the batteries damaged?', icon: battery, left: true, l: 'know', r: 'cannot see', foot: ['Before the deal, this can lead', 'to adverse selection.'] },
      { title: 'Hidden action', fact: 'Was maintenance skipped?', icon: wrench, left: true, l: 'choose', r: 'cannot see', foot: ['After the deal, this can lead', 'to moral hazard.'] },
    ];
    return (W) => {
      const wide = W >= 600, gap = 14, pw = wide ? (W - 2 * gap) / 3 : W, ph = 318;
      const H = wide ? ph : 3 * ph + 2 * gap;
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': ALT.sightlines });
      PANELS.forEach((p, i) => {
        const g = s('g', { transform: wide ? `translate(${i * (pw + gap)} 0)` : `translate(0 ${i * (ph + gap)})` });
        const c = pw / 2, reach = Math.min(pw / 2 - 52, 100), top = 94, y = 172;
        g.append(s('rect', { width: pw, height: ph, rx: 8, fill: 'var(--cf-panel)' }));
        g.append(text(c, 30, p.title, 'cf-strong', 'middle'), text(c, 53, p.fact, '', 'middle'));
        for (const side of [-1, 1]) g.append(sight(c + side * (reach - 7), y - 20, c + side * 21, top + 22, side < 0 && p.left));
        g.append(p.icon(c, top));
        g.append(person(c - reach, y, 'Founders', p.l), person(c + reach, y, 'Investors', p.r));
        g.append(line(16, 264, pw - 16, 264, 'var(--cf-line)', 1), text(c, 286, p.foot[0], '', 'middle'), text(c, 305, p.foot[1], '', 'middle'));
        svg.append(g);
      });
      plot.replaceChildren(svg);
    };
  };
  ALT.sightlines = 'Three panels with founders on the left, investors on the right, and a fact between them. '
    + 'Shared uncertainty: neither side can know whether a storm will interrupt deliveries. '
    + 'Hidden information: founders know the batteries are damaged, and investors cannot see it. Before the deal, this can lead to adverse selection. '
    + 'Hidden action: founders choose whether to skip maintenance, and investors cannot see the choice. After the deal, this can lead to moral hazard.';

  // ---------- the used-laptop market ----------
  FIGURES.lemons = (root) => {
    let share = 0.5, step = STATIC ? 1 : 0, W = 0;
    const N = 20;
    const plot = h('div', { class: 'cf-plot' }), say = h('p', { class: 'cf-say', 'aria-live': 'polite' }), data = dataBox();
    const mix = slider({
      label: 'Reliable share of the laptops', min: 10, max: 90, step: 5, value: 50,
      format: (v) => v + '%', change: (v) => { share = v / 100; draw(W); },
    });
    root.append(
      h('p', { class: 'cf-prompt' }, 'Before step 2, predict who accepts and what buyers will pay afterward. Once you have taken all three steps, raise the reliable share until every owner stays.'),
      h('div', { class: 'cf-controls' }, [steps('Steps in the market', ['1. Buyers offer the average', '2. Who accepts?', '3. What would buyers pay now?'], step, (i) => { step = i; draw(W); }), mix.node]),
      plot, say, data.node);

    const draw = (width) => {
      W = width; if (!W) return;
      const m = lemons(share), wide = W >= 560, nRel = Math.round(share * N), left = step > 0 && !m.stays;
      const price = step === 2 ? m.revised : m.average;
      const perRow = wide ? N : N / 2, cell = Math.min(W / perRow, 34), k = Math.min(1, (cell - 5) / 27), rowH = 34;
      const poolRows = N / perRow, top = 26 + poolRows * rowH + 14;
      const x0 = wide ? 122 : 12, x1 = W - (wide ? 24 : 16), X = (v) => x0 + (v - 350) / 900 * (x1 - x0);
      const bandY = top + 74, bandGap = wide ? 82 : 104, axisY = bandY + bandGap + 58, H = axisY + 46;
      const label = `Of ${N} laptops, ${nRel} are reliable and ${N - nRel} need repairs. Buyers ${step === 2 ? 'would now pay' : 'offer'} ${usd(price)}. `
        + `Reliable owners need at least $1,000; owners of laptops that need repairs need at least $400.`;
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label });

      // the pool of laptops
      svg.append(text(0, 15, left ? `Still offered: ${N - nRel} that need repairs` : `Offered for sale: ${nRel} reliable, ${N - nRel} that need repairs`, 'cf-strong'));
      for (let i = 0; i < N; i++) {
        const c = i % perRow, r = Math.floor(i / perRow);
        svg.append(laptop(c * cell, 24 + r * rowH, k, i >= nRel, left && i < nRel));
      }

      // the price axis
      const ticks = [400, 600, 800, 1000, 1200];
      ticks.forEach((v) => svg.append(line(X(v), bandY - 30, X(v), axisY, 'var(--cf-grid)', 1), text(X(v), axisY + 20, usd(v), 'cf-tick', 'middle')));
      svg.append(line(x0, axisY, x1, axisY, 'var(--cf-line)', 1), text(x1, axisY + 42, 'Price of one laptop', 'cf-tick', 'end'));

      // the offer
      const px = X(price), above = top + 22;
      if (step === 2 && !m.stays) svg.append(line(X(m.average), above + 8, X(m.average), axisY, 'var(--cf-ink-3)', 1.5, { 'stroke-dasharray': '6 4' }));
      svg.append(line(px, above + 8, px, axisY, 'var(--cf-value)', 3));
      const side = px > W * 0.6 ? 'end' : px < W * 0.3 ? 'start' : 'middle', shift = side === 'end' ? 6 : side === 'start' ? -6 : 0;
      svg.append(text(px + shift, above, (step === 2 && !m.stays ? 'Buyers now pay at most ' : 'Buyers offer ') + usd(price), 'cf-strong', side));

      // each type: from the owner's minimum to the buyer's value
      [['reliable', 'Reliable'], ['repair', 'Needs repairs']].forEach(([key, name], i) => {
        const t = m[key], y = bandY + i * bandGap, gone = key === 'reliable' && left, takes = price >= t.owner;
        const g = s('g', gone ? { opacity: 0.4 } : {});
        g.append(s('rect', { x: X(t.owner), y: y - 6, width: X(t.buyer) - X(t.owner), height: 12, fill: 'var(--cf-line)' }));
        g.append(s('circle', { cx: X(t.owner), cy: y, r: 8, fill: 'var(--cf-ask)', stroke: 'var(--cf-paper)', 'stroke-width': 2 }), s('circle', { cx: X(t.buyer), cy: y, r: 8, fill: 'var(--cf-value)', stroke: 'var(--cf-paper)', 'stroke-width': 2 }));
        svg.append(g, text(X(t.owner), y + 27, usd(t.owner), 'cf-tick cf-halo', 'middle'), text(X(t.buyer), y + 27, usd(t.buyer), 'cf-tick cf-halo', 'middle'));
        const verdict = step === 0 ? '' : gone ? (step === 2 ? 'has left' : 'refuses') : takes ? 'accepts' : 'refuses';
        if (wide) { svg.append(text(0, y + 1, name, 'cf-strong')); if (verdict) svg.append(text(0, y + 20, 'Owner ' + verdict, '')); }
        else svg.append(text(x0, y - 18, name + (verdict ? ': owner ' + verdict : ''), 'cf-strong cf-halo', 'start'));
      });

      // how far the average falls short of the reliable owner's minimum
      if (step === 1 && !m.stays) {
        const y = bandY + 44, a = X(price) + 3, b = X(1000);
        svg.append(line(a, y, b, y, 'var(--cf-ask)', 2), line(b, y - 5, b, y + 5, 'var(--cf-ask)', 2), text(b + 8, y + 5, usd(1000 - price) + ' too low', '', 'start'));
      }

      plot.replaceChildren(legend([['', 'var(--cf-ask)', 'Least the owner will accept'], ['', 'var(--cf-value)', 'Most a buyer would pay if the type were known'], ['cf-bar', 'var(--cf-value)', step === 2 ? 'What buyers will pay for an unknown laptop' : 'Offer for an unknown laptop']]), svg);

      const pct = Math.round(share * 100), avg = usd(m.average);
      say.textContent = [
        `Buyers cannot tell the types apart, so they value a laptop at the average of the pool: ${pct}% × $1,200 + ${100 - pct}% × $600 = ${avg}.`,
        m.stays ? `Every owner accepts. ${avg} is at least the $1,000 that a reliable owner needs, so the pool does not change.`
          : `Owners of laptops that need repairs accept. Reliable owners need $1,000, so they refuse ${avg} and withdraw.`,
        m.stays ? `No owner withdrew, so the average still describes the pool. Buyers can offer up to ${avg}, and both types trade. Hidden information does not stop every market.`
          : `Only laptops that need repairs remain, so buyers will pay at most $600. The ${avg} average described a pool that no longer exists. Each reliable laptop that goes unsold loses a possible gain of $200.`,
      ][step];
      data.set(table(['Type', 'Laptops in the first pool', 'Least the owner accepts', 'Most a buyer pays if type is known', `Response to ${avg}`], [
        ['Reliable', String(nRel), '$1,000', '$1,200', m.stays ? 'Accept' : 'Refuse'], ['Needs repairs', String(N - nRel), '$400', '$600', 'Accept']]));
    };
    return draw;
  };

  // ---------- the value of a promised payment ----------
  FIGURES.accretion = (root) => {
    let rate = 0.05, t = STATIC ? 1 : 0, W = 0, geo = null;
    const plot = h('div', { class: 'cf-plot' }), say = h('p', { class: 'cf-say', 'aria-live': 'polite' }), data = dataBox();
    const when = (v) => {
      if (v === 0) return 'Today';
      const y = Math.floor(v), mo = Math.round((v - y) * 12), parts = [];
      if (y) parts.push(y === 1 ? 'One year' : 'Two years'); if (mo) parts.push(mo + ' months');
      return parts.join(' and ') + ' from today';
    };
    const date = slider({ label: 'Date', min: 0, max: 2, step: 0.25, value: t, format: when, change: (v) => { t = v; draw(W); } });
    const rates = slider({ label: 'Annual interest rate', min: 0, max: 20, step: 1, value: 5, format: (v) => v + '%', change: (v) => { rate = v / 100; draw(W); } });
    root.append(
      h('p', { class: 'cf-prompt' }, 'Move the date forward and watch the value rise with no cash received. Then predict what a higher rate does to the value today, and check.'),
      h('div', { class: 'cf-controls cf-two' }, [date.node, rates.node]), plot, say, data.node);

    const draw = (width) => {
      W = width; if (!W) return;
      const H = W >= 560 ? 330 : 300, L = 58, R = W - 28, T = 34, B = H - 38, lo = 600, hi = 1000;
      const X = (v) => L + v / 2 * (R - L), Y = (v) => B - (v - lo) / (hi - lo) * (B - T), V = (v, r) => claim(r === undefined ? rate : r, v);
      const v0 = V(0), now = V(t), gain = now - v0;
      geo = { L, R };
      const curve = (r, a, b) => { const p = []; for (let i = 0; i <= 48; i++) { const u = a + (b - a) * i / 48; p.push([X(u), Y(V(u, r))]); } return p; };
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', style: 'touch-action:pan-y;cursor:ew-resize', 'aria-label': `Value of $1,000 due in two years at ${Math.round(rate * 100)}%. ${when(t)}: ${usd(now, 2)}. It starts at ${usd(v0, 2)} and reaches $1,000 at the end of Year 2.` });
      [600, 700, 800, 900, 1000].forEach((v) => svg.append(line(L, Y(v), R, Y(v), 'var(--cf-grid)', 1), text(L - 10, Y(v) + 5, usd(v), 'cf-tick', 'end')));
      svg.append(line(L, B, R, B, 'var(--cf-line)', 1));
      ['Today', W >= 480 ? 'End of Year 1' : 'Year 1', W >= 480 ? 'End of Year 2' : 'Year 2'].forEach((d, i) => svg.append(line(X(i), B, X(i), B + 6, 'var(--cf-ink-3)', 1), text(X(i), B + 24, d, 'cf-tick', i === 2 ? 'end' : i ? 'middle' : 'start')));
      if (rate !== 0.05) {
        const y5 = Y(V(0, 0.05));
        svg.append(s('path', { d: path(curve(0.05, 0, 2)), fill: 'none', stroke: 'var(--cf-ink-3)', 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }));
        if (Math.abs(Y(v0) - y5) > 46) svg.append(text(L + 10, y5 + (rate > 0.05 ? -12 : 22), 'at 5%: $907.03', 'cf-tick cf-halo'));
      }
      if (t > 0 && gain > 0) svg.append(s('path', { d: path(curve(rate, 0, t).concat([[X(t), Y(v0)]])) + 'Z', fill: 'var(--cf-income-soft)' }), line(X(0), Y(v0), X(t), Y(v0), 'var(--cf-ink-3)', 1), line(X(t), Y(v0), X(t), Y(now), 'var(--cf-income)', 4));
      svg.append(s('path', { d: path(curve(rate, 0, 2)), fill: 'none', stroke: 'var(--cf-value)', 'stroke-width': 2, 'stroke-linejoin': 'round', opacity: 0.45 }));
      if (t > 0) svg.append(s('path', { d: path(curve(rate, 0, t)), fill: 'none', stroke: 'var(--cf-value)', 'stroke-width': 4, 'stroke-linecap': 'round' }));
      svg.append(s('circle', { cx: X(2), cy: Y(1000), r: 7, fill: 'var(--cf-cash)', stroke: 'var(--cf-paper)', 'stroke-width': 2 }));
      svg.append(text(R, T - 15, t === 2 ? '$1,000 arrives' : '$1,000 is due', 'cf-strong', 'end'));
      if (t < 2) {
        const dot = s('circle', { cx: X(t), cy: Y(now), r: 9, fill: 'var(--cf-value)', stroke: 'var(--cf-paper)', 'stroke-width': 2 });
        // Labels sit below the curve, clear of the line, and flip side near the right edge
        const end = t > 1.4, near = t > 0 && X(t) < L + 88, side = t === 0 || near ? 'start' : end ? 'end' : 'middle', lx = t === 0 ? X(0) + 6 : near ? L + 8 : X(t);
        const ly = t === 0 ? Y(now) + 34 : gain > 0 ? Math.max(Y(v0) + 24, Y(now) + 30) : Y(now) + 30;
        svg.append(dot, text(lx, ly, usd(now, 2), 'cf-num cf-halo', side));
        if (gain > 0) svg.append(text(lx, ly + 20, '+' + usd(gain, 2) + ' since today', 'cf-halo', side));
      }
      plot.replaceChildren(legend([['cf-bar', 'var(--cf-value)', 'Value of the claim'], ['cf-area', 'var(--cf-income)', 'Gain since today'], ['', 'var(--cf-cash)', 'Cash payment']]), svg);

      const pct = Math.round(rate * 100) + '%';
      say.textContent = rate === 0 ? 'At 0%, waiting costs nothing. The claim is worth $1,000 on every date, so it earns nothing while the owner waits.'
        : t === 0 ? `At ${pct}, $1,000 due in two years is worth ${usd(v0, 2)} today. The missing ${usd(1000 - v0, 2)} is what the owner earns by waiting.`
          : t === 2 ? `The $1,000 arrives. The owner recovers the ${usd(v0, 2)} invested and has earned ${usd(1000 - v0, 2)} over two years.`
            : `${when(t)}, the claim is worth ${usd(now, 2)}. It has gained ${usd(gain, 2)} because the payment is closer. Cash received so far is $0.`;
      data.set(table(['Date', 'Value of the claim', 'Gain during the year', 'Cash received'], [
        ['Today', usd(V(0), 2), '', '$0'], ['End of Year 1', usd(V(1), 2), usd(V(1) - V(0), 2), '$0'], ['End of Year 2, as the payment arrives', '$1,000.00', usd(V(2) - V(1), 2), '$1,000']]));
    };
    drag(plot, (px) => { const v = geo ? clamp(Math.round((px * W - geo.L) / (geo.R - geo.L) * 8) / 4, 0, 2) : t; if (v !== t) { t = v; date.set(v); draw(W); } });
    return draw;
  };

  // ---------- 100 cases ----------
  // The main text holds the mix at 50 of 100. The box for after Day 7 lets the reader change it.
  const casesFigure = (varies) => (root) => {
    let high = varies && STATIC ? 25 : 50, step = varies || STATIC ? 3 : 0, W = 0; // step 3 shows both pools at once
    const plot = h('div', { class: 'cf-plot' }), say = h('p', { class: 'cf-say', 'aria-live': 'polite' }), data = dataBox();
    root.append(
      h('p', { class: 'cf-prompt' }, varies
        ? 'Before you move the control, predict what happens to the 80% when high demand becomes less common. The report itself does not change.'
        : 'The report is favorable in 80% of high cases and 20% of low cases. Before each step, predict how many cases will be in the pool and how many of them will be high.'),
      h('div', { class: 'cf-controls' }, varies
        ? slider({ label: 'High-demand cases out of 100', min: 10, max: 90, step: 5, value: high, format: (v) => v + ' of 100', change: (v) => { high = v; draw(W); } }).node
        : steps('Which cases to look at', ['1. Before the report', '2. After a favorable report', '3. After an unfavorable report'], step, (i) => { step = i; draw(W); })),
      plot, say, data.node);

    const dot = (x, y, r, isHigh, dim) => s('circle', Object.assign({ cx: x, cy: y, r: isHigh ? r : r - 1 }, dim ? { opacity: 0.25 } : {},
      isHigh ? { fill: 'var(--cf-ink)' } : { fill: 'none', stroke: 'var(--cf-ink-3)', 'stroke-width': 2 }));

    const draw = (width) => {
      W = width; if (!W) return;
      const m = cases(high), mid = W / 2, d = Math.min(18, (W - 2) / 20), gap = 14, pw = Math.min(300, (W - gap) / 2), e = Math.min(18, (pw - 14) / 10);
      const gridY = 30, poolY = gridY + 5 * d + 40, rows = varies ? 8 : 5, ph = 40 + rows * e + 62, H = poolY + ph + 2;
      const pools = [['Favorable report', m.fav, 1], ['Unfavorable report', m.unf, 2]];
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `One hundred cases, ${m.all.high} with high demand. `
        + (step === 0 ? 'The report has not arrived.' : pools.filter((p) => step === 3 || p[2] === step).map(([n, p]) => `${n}: ${p.all} cases, of which ${p.high} are high, or ${percent(p.share)}.`).join(' ')) });

      svg.append(text(mid, 16, `Before the report: ${m.all.high} of 100 are high`, 'cf-strong', 'middle'));
      for (let i = 0; i < 100; i++) {
        const isHigh = i < high, fav = isHigh ? i < m.fav.high : i - high < m.fav.low;
        svg.append(dot(mid + (i % 20 - 9.5) * d, gridY + (Math.floor(i / 20) + 0.5) * d, d * 0.36, isHigh, (step === 1 && !fav) || (step === 2 && fav)));
      }
      pools.forEach(([name, p, at], k) => {
        const x = mid + (k ? gap / 2 : -gap / 2 - pw), c = x + pw / 2, open = step >= at, focus = step === at, base = poolY + 40 + rows * e;
        svg.append(s('path', { d: `M${mid} ${poolY - 34}V${poolY - 20}H${c}V${poolY}`, fill: 'none', stroke: focus ? 'var(--cf-ink)' : 'var(--cf-line)', 'stroke-width': focus ? 2.5 : 1.5 }));
        svg.append(s('rect', Object.assign({ x: x + 1.5, y: poolY, width: pw - 3, height: ph, rx: 8, fill: open ? 'var(--cf-panel)' : 'none', stroke: focus ? 'var(--cf-ink)' : 'var(--cf-line)', 'stroke-width': focus ? 2.5 : 1.5 }, open ? {} : { 'stroke-dasharray': '5 5' })));
        svg.append(text(c, poolY + 24, name, 'cf-strong', 'middle'));
        if (!open) { svg.append(text(c, base, '?', 'cf-num', 'middle')); return; }
        for (let i = 0; i < p.all; i++) svg.append(dot(c + (i % 10 - 4.5) * e, poolY + 38 + (Math.floor(i / 10) + 0.5) * e, e * 0.36, i < p.high, step < 3 && !focus));
        svg.append(text(c, base + 28, percent(p.share), 'cf-num', 'middle'), text(c, base + 49, `${p.high} of ${p.all} are high`, '', 'middle'));
      });
      plot.replaceChildren(legend([['', 'var(--cf-ink)', 'High demand'], ['cf-ring', '', 'Low demand']]), svg);

      const f = m.fav, u = m.unf;
      say.textContent = varies
        ? `A favorable report goes to ${f.high} high cases and ${f.low} low cases, so ${f.high} of ${f.all} are high: ${percent(f.share)}. `
          + (high === 50 ? 'With equal numbers of high and low cases, this matches the 80% of high cases that get a favorable report.'
            : `The report still finds 80% of the high cases. The answer changed because high cases are now ${high < 50 ? 'less' : 'more'} common.`)
        : ['Fifty of the 100 cases are high, so the prior probability is 50%. The report has not arrived.',
          'Look only at the 50 cases with a favorable report. Forty of them are high, so the probability is 80%. No case changed. The pool you look at changed.',
          'Look only at the 50 cases with an unfavorable report. Ten of them are high, so the probability is 20%. These are the other half of the same 100 cases.', ''][step];
      const row = (name, p) => [name, String(p.high), String(p.low), String(p.all), percent(p.share)];
      data.set(table(['Report', 'High demand', 'Low demand', 'All cases', 'Share that is high'], [row('Favorable', f), row('Unfavorable', u), row('All 100 cases', m.all)]));
    };
    return draw;
  };
  FIGURES.cases = casesFigure(false);
  FIGURES['cases-share'] = casesFigure(true);

  // ---------- a report that changes the action ----------
  // The main text holds the price at $650. The box for after Day 7 lets the reader change it.
  const actionFigure = (varies) => (root) => {
    let price = 650, step = varies || STATIC ? 3 : 0, W = 0;
    const plot = h('div', { class: 'cf-plot' }), say = h('p', { class: 'cf-say', 'aria-live': 'polite' }), data = dataBox();
    root.append(
      h('p', { class: 'cf-prompt' }, varies
        ? 'Predict a price at which the report is worth nothing. Then move the price and check. The report and the payoffs do not change.'
        : 'The price is $650. Before each step, decide whether you would buy or pass.'),
      h('div', { class: 'cf-controls' }, varies
        ? slider({ label: 'Price of the claim', min: 450, max: 750, step: 10, value: price, format: (v) => usd(v), change: (v) => { price = v; draw(W); } }).node
        : steps('What the investor knows', ['1. No report', '2. Favorable report', '3. Unfavorable report', '4. What is the report worth?'], step, (i) => { step = i; draw(W); })),
      plot, say, data.node);

    const choice = (a) => a.tie ? 'Buy or pass: $0' : a.buy ? `Buy: gain ${usd(a.gain)}` : 'Pass: $0';
    const draw = (width) => {
      W = width; if (!W) return;
      const m = decision(price), wide = W >= 560, x0 = wide ? 158 : 22, x1 = W - (wide ? 138 : 22), X = (v) => x0 + (v - 400) / 400 * (x1 - x0);
      const top = 50, rowGap = wide ? 62 : 80, first = top + (wide ? 30 : 48), rowsEnd = first + 2 * rowGap + 40;
      const tentT = rowsEnd + 46, tentB = tentT + 80, axisY = varies ? tentB : rowsEnd, H = axisY + (varies ? 48 : wide ? 82 : 104);
      const px = X(price), rows = [['No report', m.none], ['Favorable report', m.fav], ['Unfavorable report', m.unf]];
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `The claim costs ${usd(price)}. `
        + rows.map(([n, a], i) => step >= i ? `${n}: it is worth ${usd(a.value)}. ${choice(a)}.` : '').filter(Boolean).join(' ') + (step === 3 ? ` The report is worth ${usd(m.worth)}.` : '') });

      [400, 500, 600, 700, 800].forEach((v) => svg.append(line(X(v), top, X(v), axisY, 'var(--cf-grid)', 1), text(X(v), axisY + 20, usd(v), 'cf-tick', 'middle')));
      svg.append(line(x0, axisY, x1, axisY, 'var(--cf-line)', 1), text(x1, axisY + 41, varies ? 'Price, and value of the claim' : 'Value of the claim', 'cf-tick', 'end'));

      if (varies) { // what the report is worth at every price, on the same dollar axis
        const Y = (v) => tentB - v / 60 * (tentB - tentT), pts = [];
        for (let v = 400; v <= 800; v += 5) pts.push([X(v), Y(decision(v).worth)]);
        svg.append(s('path', { d: path(pts) + 'Z', fill: 'var(--cf-income-soft)' }), s('path', { d: path(pts), fill: 'none', stroke: 'var(--cf-income)', 'stroke-width': 2.5, 'stroke-linejoin': 'round' }));
      }
      svg.append(line(px, top - 4, px, axisY, 'var(--cf-ask)', 3), text(px, 18, 'Price ' + usd(price), 'cf-strong', 'middle'), text(px - 12, 40, 'Pass', '', 'end'), text(px + 12, 40, 'Buy', '', 'start'));

      rows.forEach(([name, a], i) => {
        const y = first + i * rowGap, seen = step >= i, vx = X(a.value);
        const verdict = seen ? choice(a) : 'Buy or pass?';
        if (wide) svg.append(text(0, y + 5, name, 'cf-strong'), text(W, y + 5, verdict, seen && a.gain ? 'cf-strong' : '', 'end'));
        else svg.append(text(0, y - 22, name, 'cf-strong cf-halo'), text(W, y - 22, verdict, 'cf-halo' + (seen && a.gain ? ' cf-strong' : ''), 'end'));
        svg.append(line(x0, y, x1, y, 'var(--cf-line)', 1));
        if (!seen) return;
        if (a.gain) svg.append(line(px + 1.5, y, vx, y, 'var(--cf-income)', 9));
        svg.append(s('circle', { cx: vx, cy: y, r: 9, fill: 'var(--cf-value)', stroke: 'var(--cf-paper)', 'stroke-width': 2 }), text(vx, y + 27, usd(a.value), 'cf-strong cf-halo', 'middle'));
      });
      const sum = `0.5 × ${usd(m.fav.gain)} + 0.5 × ${usd(m.unf.gain)}` + (m.none.gain ? ` − ${usd(m.none.gain)}` : '') + ` = ${usd(m.worth)}`;
      if (varies) {
        const y = tentB - m.worth / 60 * (tentB - tentT), end = price > 600;
        svg.append(text(0, wide ? tentB - 34 : tentT - 14, 'Worth of the report', 'cf-strong cf-halo'));
        svg.append(s('circle', { cx: px, cy: y, r: 7, fill: 'var(--cf-income)', stroke: 'var(--cf-paper)', 'stroke-width': 2 }), text(px + (end ? 14 : -14), y + (m.worth > 45 ? 6 : -6), usd(m.worth), 'cf-num cf-halo', end ? 'start' : 'end'));
      } else if (step === 3) {
        if (wide) svg.append(text(0, axisY + 72, 'Worth of the report: ' + sum, 'cf-strong'));
        else svg.append(text(0, axisY + 72, 'Worth of the report:', 'cf-strong'), text(0, axisY + 93, sum, 'cf-strong'));
      }
      plot.replaceChildren(legend([['', 'var(--cf-value)', 'What the claim is worth to the investor'], ['cf-bar', 'var(--cf-ask)', 'Price the seller asks'], ['cf-area', 'var(--cf-income)', varies ? 'Gain, and worth of the report' : 'Gain from buying']]), svg);

      const at = usd(price);
      say.textContent = !varies ? [
        'With no report, the claim is worth $600. That is less than the $650 price, so she passes and earns $0.',
        'After a favorable report, the claim is worth $720. She buys at $650 and gains $70. The report changed her action.',
        'After an unfavorable report, the claim is worth $480. She passes, which is what she would have done with no report.',
        'Each report arrives half the time, so its expected benefit is 0.5 × $70 + 0.5 × $0 = $35. She earns $0 without it, so $35 is the most she would pay.'][step]
        : price <= 480 ? `At ${at}, she can buy whatever the report says. It never gives her a reason to change her action, so it is worth $0.`
          : price >= 720 ? `At ${at}, she can pass whatever the report says. It never gives her a reason to change her action, so it is worth $0.`
            : price === 600 ? 'At $600, buying and passing are equally good with no report. The report helps most here: half the time she buys and gains $120, so it is worth $60.'
              : price < 600 ? `At ${at}, she would buy with no report and gain ${usd(m.none.gain)}. An unfavorable report tells her to pass and avoid a ${usd(price - 480)} loss. That happens half the time, so the report is worth ${usd(m.worth)}.`
                : `At ${at}, she would pass with no report. A favorable report tells her to buy and gain ${usd(m.fav.gain)}. That happens half the time, so the report is worth ${usd(m.worth)}.`;
      const row = ([n, a]) => [n, usd(a.value), a.tie ? 'Buy or pass' : a.buy ? 'Buy' : 'Pass', usd(a.gain)];
      data.set(table(['Information', 'Value of the claim', `Action at ${at}`, 'Gain'], rows.filter((r, i) => step >= i).map(row).concat(step === 3 ? [['Worth of the report', '', '', usd(m.worth)]] : [])));
    };
    return draw;
  };
  FIGURES.action = actionFigure(false);
  FIGURES['action-price'] = actionFigure(true);

  // ---------- news at one instant ----------
  // The main text shows only high demand. The box for after Day 6 adds low demand.
  const newsFigure = (both) => (root) => {
    let step = both || STATIC ? 2 : 0, state = both ? 'low' : 'high', W = 0;
    const m = news(), plot = h('div', { class: 'cf-plot' }), say = h('p', { class: 'cf-say', 'aria-live': 'polite' }), data = dataBox();
    root.append(
      h('p', { class: 'cf-prompt' }, both
        ? 'Switch between the two states. Predict which parts of the picture move and which stay where they are.'
        : 'Take the steps in order. Before step 3, decide which part of Year 1 income comes from time and which part comes from news.'),
      h('div', { class: 'cf-controls' }, both
        ? steps('State of demand', ['High demand', 'Low demand'], 1, (i) => { state = i ? 'low' : 'high'; draw(W); })
        : steps('Steps through Year 1', ['1. The year passes', '2. The owner receives $660', '3. The news arrives'], step, (i) => { step = i; draw(W); })),
      plot, say, data.node);

    const draw = (width) => {
      W = width; if (!W) return;
      const wide = W >= 560, now = m[state], other = m[state === 'high' ? 'low' : 'high'], up = now.news > 0;
      const H = wide ? 366 : 356, L = wide ? 62 : 52, R = W - 2, T = 44, B = H - 56, X1 = L + (R - L) * (wide ? 0.38 : 0.36), bw = R - X1;
      const Y = (v) => B - v / 1300 * (B - T), XP = X1 + bw * (wide ? 0.3 : 0.24), XN = X1 + bw * (wide ? 0.68 : 0.64), peak = m.open + m.normal;
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Value of Campus Curb's claims. It starts at ${usd(m.open, 2)} and earns a normal return of ${usd(m.normal, 2)} during Year 1.`
        + (step > 0 ? ' At the end of Year 1, the owner receives $660, and the remaining claim is worth $600.' : '')
        + (step > 1 ? ` On the same date, news of ${state} demand moves it to ${usd(now.after)}, a change of ${usd(now.news)}. Year 1 income is ${usd(now.income, 2)}.` : '') });
      // The end of Year 1 is one instant. It is drawn wide so that the events on that date can be told apart.
      svg.append(s('rect', { x: X1, y: 0, width: bw, height: B, rx: 6, fill: 'var(--cf-panel)' }));
      [0, 400, 800, 1200].forEach((v) => svg.append(line(L, Y(v), R, Y(v), 'var(--cf-grid)', 1), text(L - 8, Y(v) + 5, usd(v), 'cf-tick', 'end')));
      svg.append(line(L, B, R, B, 'var(--cf-line)', 1), line(L, B, L, B + 6, 'var(--cf-ink-3)', 1), text(L, B + 24, 'Purchase', 'cf-tick', 'start'));
      svg.append(text(X1 + bw / 2, B + 24, 'End of Year 1', 'cf-strong', 'middle'), text(X1 + bw / 2, B + 44, 'one instant, drawn wide', 'cf-tick', 'middle'));

      // time: the normal return
      const curve = []; for (let i = 0; i <= 24; i++) curve.push([L + (X1 - L) * i / 24, Y(m.open * Math.pow(1 + RATE, i / 24))]);
      svg.append(s('path', { d: path(curve.concat([[X1, Y(m.open)]])) + 'Z', fill: 'var(--cf-income-soft)' }), line(L, Y(m.open), X1, Y(m.open), 'var(--cf-ink-3)', 1));
      const value = (pts) => s('path', { d: path(pts), fill: 'none', stroke: 'var(--cf-value)', 'stroke-width': 4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
      svg.append(value(curve), line(X1, Y(m.open), X1, Y(peak), 'var(--cf-income)', 5));
      svg.append(text(wide ? L + 6 : L, wide ? Y(m.open) - 14 : Y(peak) - 12, usd(m.open, 2), 'cf-strong cf-halo'));
      svg.append(text(X1 - 8, Y(m.open) + 22, '+' + usd(m.normal, 2), 'cf-strong', 'end'), text(X1 - 8, Y(m.open) + 41, 'normal return', '', 'end'));
      svg.append(value([[X1, Y(peak)], [step ? XP : XP - 10, Y(peak)]]), text(X1 + 8, Y(peak) - 12, wide ? '$660 cash + $600 claim' : '$660 + $600', 'cf-strong'));

      const arrow = (x, from, to, color) => { // a vertical change on one date
        const dir = to < from ? -1 : 1, tip = to - dir * 3;
        return s('g', {}, [line(x, from, x, tip - dir * 9, color, 5), s('path', { d: `M${x - 8} ${tip - dir * 10}H${x + 8}L${x} ${tip}Z`, fill: color })]);
      };
      if (step > 0) {
        svg.append(arrow(XP, Y(peak), Y(m.before), 'var(--cf-cash)'), text(XP + 13, Y(peak) + 22, '−$660', 'cf-strong'), text(XP + 13, Y(peak) + 41, 'cash to owner', ''));
        svg.append(value([[XP, Y(m.before)], [step > 1 ? XN : R - 6, Y(m.before)]]), text((XP + (step > 1 ? XN : R)) / 2, Y(m.before) + (up ? 26 : -13), usd(m.before), 'cf-num', 'middle'));
      }
      if (step > 1) {
        svg.append(line(XN, Y(m.before), R - 6, Y(m.before), 'var(--cf-ink-3)', 1.5, { 'stroke-dasharray': '6 4' }));
        if (both) svg.append(line(XN, Y(other.after), R - 6, Y(other.after), 'var(--cf-ink-3)', 1.5, { 'stroke-dasharray': '6 4' }), text((XN + R) / 2, Y(other.after) + (up ? 20 : -9), usd(other.after), 'cf-tick', 'middle'));
        svg.append(arrow(XN, Y(m.before), Y(now.after), 'var(--cf-income)'), value([[XN, Y(now.after)], [R - 6, Y(now.after)]]), text((XN + R) / 2, Y(now.after) + (up ? -13 : 28), usd(now.after), 'cf-num', 'middle'));
        const ny = (Y(m.before) + Y(now.after)) / 2 + 5, sign = (up ? '+' : '') + usd(now.news);
        svg.append(text(XN + 13, ny, wide ? sign + ' news' : sign, 'cf-strong'));
      }
      plot.replaceChildren(legend([['cf-bar', 'var(--cf-value)', 'Value of the claims'], ['cf-area', 'var(--cf-income)', 'Income: normal return and news'], ['cf-area', 'var(--cf-cash)', 'Cash paid to the owner']]), svg);

      const total = (st) => `$114.55 ${st.news < 0 ? '−' : '+'} $200.00 = ${usd(st.income, 2)}`;
      say.textContent = both
        ? `On the same date, the claim ${up ? 'rises' : 'falls'} from $600 to ${usd(now.after)}. The news is ${up ? '+' : ''}${usd(now.news)}, so Year 1 income is ${total(now)}. The normal return and the $660 of cash are the same in both states.`
        : ['Buying at $1,145.45 and earning 10% gives a normal return of $114.55. This part of income comes from the passage of time.',
          'The $660 receipt goes to the owner. Only the Year 2 claim remains. Just before the news, it is worth $660 ÷ 1.10 = $600.',
          `Everyone learns that demand is high, and the claim goes from $600 to $880 ÷ 1.10 = $800. No time passes, so the $200 change is all news. Year 1 income is ${total(now)}.`][step];
      const cell = (f) => both ? [f(m.high), f(m.low)] : [f(m.high)], last = [];
      if (step > 0) last.push(['Cash paid to the owner'].concat(cell(() => usd(-660, 2))), ['Just before the news'].concat(cell(() => usd(m.before, 2))));
      if (step > 1) last.push(['News'].concat(cell((q) => usd(q.news, 2))), ['Just after the news'].concat(cell((q) => usd(q.after, 2))), ['Year 1 income: normal return plus news'].concat(cell((q) => usd(q.income, 2))));
      data.set(table(['Year 1'].concat(both ? ['High demand', 'Low demand'] : ['High demand']), [
        ['Value at purchase'].concat(cell(() => usd(m.open, 2))), ['Normal return'].concat(cell(() => usd(m.normal, 2)))].concat(last)));
    };
    return draw;
  };
  FIGURES.news = newsFigure(false);
  FIGURES['news-low'] = newsFigure(true);

  // ---------- lower cash or a higher rate ----------
  FIGURES.risky = (root) => {
    let chance = 0.1, rate = 0.05, W = 0;
    const start = risky(chance, rate), plot = h('div', { class: 'cf-plot' }), say = h('p', { class: 'cf-say', 'aria-live': 'polite' }), data = dataBox();
    const none = slider({ label: 'Chance that Claim B pays nothing', min: 0, max: 50, step: 5, value: 10, format: (v) => v + '%', change: (v) => { chance = v / 100; draw(W); } });
    const rates = slider({ label: 'Discount rate for both claims', min: 0, max: 15, step: 1, value: 5, format: (v) => v + '%', change: (v) => { rate = v / 100; draw(W); } });
    root.append(
      h('p', { class: 'cf-prompt' }, 'Raise the chance that Claim B pays nothing, and see which bars move. Then set it back to 10%. Before you raise the rate, predict which bars will move this time.'),
      h('div', { class: 'cf-controls cf-two' }, [none.node, rates.node]), plot, say, data.node);

    const draw = (width) => {
      W = width; if (!W) return;
      const m = risky(chance, rate), X = (v) => v / 1000 * (W - 4), c = Math.round(chance * 100), r = Math.round(rate * 100), gap = 48, group = 144, H = 2 * group - 8;
      const cents = (v) => usd(v, Math.abs(v - Math.round(v)) < 0.005 ? 0 : 2);
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `At ${r}%, Claim A has expected cash of ${cents(m.a.cash)} and is worth ${cents(m.a.value)}. Claim B pays nothing with a ${c}% chance. Its expected cash is ${cents(m.b.cash)}, and it is worth ${cents(m.b.value)}.` });
      [['Claim A: $1,000 for certain', m.a, start.a], [c ? `Claim B: ${100 - c}% chance of $1,000` + (W >= 480 ? `, ${c}% chance of $0` : '') : 'Claim B: now $1,000 for certain', m.b, start.b]].forEach(([name, v, was], i) => {
        const y = i * group;
        svg.append(text(0, y + 16, name, 'cf-strong'));
        [['Expected cash in Year 2: ', 'cash', 'var(--cf-cash)', m.cashGap], ['Value today: ', 'value', 'var(--cf-value)', m.valueGap]].forEach(([label, key, color, less], j) => {
          const yy = y + 40 + j * gap;
          svg.append(text(0, yy, label + cents(v[key]), ''));
          if (i && less > 0.004) svg.append(text(W, yy, cents(less) + (W >= 480 ? ' less than Claim A' : ' less'), '', 'end'));
          svg.append(s('rect', { x: 0, y: yy + 7, width: Math.max(0, X(v[key])), height: 18, rx: 3, fill: color }));
          if (Math.abs(v[key] - was[key]) > 0.004) svg.append(line(X(was[key]), yy + 7, X(was[key]), yy + 29, 'var(--cf-paper)', 5), line(X(was[key]), yy + 7, X(was[key]), yy + 29, 'var(--cf-ink)', 2, { 'stroke-dasharray': '4 3' }));
        });
      });
      plot.replaceChildren(legend([['cf-area', 'var(--cf-cash)', 'Expected cash'], ['cf-area', 'var(--cf-value)', 'Value today']].concat(STATIC ? [] : [['cf-dash', '', 'Where a bar started, once it moves']])), svg);

      const diff = c ? ` Claim B is worth ${cents(m.valueGap)} less than Claim A.` : '';
      say.textContent = r === 5
        ? c === 10 ? 'Claim B is worth $90.70 less than Claim A. Its expected cash is $100 lower, and both claims use the same 5% rate.'
          : c === 0 ? 'Now both claims pay $1,000 for certain, so both are worth $907.03. The rate is still 5%.'
            : `Only Claim B moved. Its expected cash is now ${cents(m.b.cash)}, and the rate is still 5%.` + diff
        : c === 10 ? `Both values moved, even the value of the certain claim. Expected cash did not move. At ${r}%, Claim A is worth ${cents(m.a.value)}.`
          : `You have changed both inputs. The chance of $0 changes Claim B's expected cash. The ${r}% rate changes the value of both claims.`;
      data.set(table(['Claim', 'Expected cash in Year 2', 'Discount rate', 'Value today'], [
        ['Claim A', cents(m.a.cash), r + '%', usd(m.a.value, 2)], ['Claim B', cents(m.b.cash), r + '%', usd(m.b.value, 2)], ['Claim B is lower by', cents(m.cashGap), '', usd(m.valueGap, 2)]]));
    };
    return draw;
  };

  // ---------- cash date and income date ----------
  FIGURES.timing = (root) => {
    let name = 'insurance', at = 0, W = 0;
    const plot = h('div', { class: 'cf-plot' }), say = h('p', { class: 'cf-say', 'aria-live': 'polite' }), data = dataBox();
    const MONTHS = ['Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun 1'], LONG = ['December', 'January', 'February', 'March', 'April', 'May'];
    const WORDS = {
      insurance: { cash: 'Cash paid for insurance', income: 'Insurance expense' },
      subscription: { cash: 'Cash received from subscribers', income: 'Subscription revenue' },
      interest: { cash: 'Cash paid for interest', income: 'Interest expense' },
    };
    const names = Object.keys(WORDS), date = (v) => v === 6 ? 'June 1' : 'End of ' + LONG[v];
    const when = slider({ label: 'Move the date', min: 0, max: 6, step: 1, value: 0, format: date, change: (v) => { at = v; draw(W); } });
    root.append(
      h('p', { class: 'cf-prompt' }, 'Pick one of the three adjustments. Before you move the date, predict which row will change.'),
      h('div', { class: 'cf-controls' }, [steps('Adjustment', ['Insurance', 'Subscription', 'Interest'], 0, (i) => { name = names[i]; draw(W); }), when.node]),
      plot, say, data.node);

    const picture = (which) => {
      const it = ITEMS[which], now = timing(which, at), w = WORDS[which], wide = W >= 560, col = W / 7, bar = Math.min(col - 6, 84);
      const block = STATIC ? Math.max(19, Math.min(28, 96 / it.months)) : Math.min(34, 126 / it.months), tall = STATIC ? block * it.months : 126, cashB = 34 + tall, incT = cashB + 30, incB = incT + 14 + block + (STATIC ? 0 : 34 - block), H = incB + 30;
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${date(at)}. ${w.cash} so far: ${usd(now.cash)}. ${w.income} so far: ${usd(now.income)}, recognized over ${now.months} of ${it.months} months.` });
      svg.append(s('rect', { x: 0, y: 0, width: (at + 1) * col, height: H, rx: 6, fill: 'var(--cf-panel)' }));
      svg.append(text(8, 20, w.cash, 'cf-strong'), text(8, incT + 2, w.income, 'cf-strong'));
      for (const y of [cashB, incB]) svg.append(line(0, y, W, y, 'var(--cf-line)', 1));
      MONTHS.forEach((mo, i) => svg.append(text((i + 0.5) * col, incB + 21, mo, i === at ? 'cf-strong' : 'cf-tick', 'middle')));
      // Each block is one month's amount. The cash stack holds the same blocks that the income row spreads out.
      const box = (i, y, done, color) => s('rect', Object.assign({ x: (i + 0.5) * col - bar / 2, y: y + 1, width: bar, height: block - 2, rx: 3 },
        done ? { fill: color } : { fill: 'none', stroke: 'var(--cf-ink-3)', 'stroke-width': 1.25, 'stroke-dasharray': '4 3' }));
      const paid = at >= it.paidAt, early = it.paidAt === 0, cx = (it.paidAt + 0.5) * col;
      for (let k = 0; k < it.months; k++) svg.append(box(it.paidAt, cashB - (k + 1) * block, paid, 'var(--cf-cash)'));
      svg.append(text(cx + (early ? 1 : -1) * (bar / 2 + 8), cashB - it.months * block / 2 + 5, usd(it.cash) + (paid ? '' : ' due June 1'), paid ? 'cf-num' : '', early ? 'start' : 'end'));
      for (let i = 0; i < it.months; i++) {
        const done = i < now.months;
        svg.append(box(i, incB - block, done, 'var(--cf-income)'));
        svg.append(s('text', { x: (i + 0.5) * col, y: incB - block / 2 + 5, 'text-anchor': 'middle', class: 'cf-tick', style: done ? 'fill:var(--cf-paper);font-weight:700' : null }, wide ? usd(it.monthly) : it.monthly.toLocaleString('en-US')));
      }
      return svg;
    };

    const draw = (width) => {
      W = width; if (!W) return;
      const it = ITEMS[name], now = timing(name, at), w = WORDS[name];
      if (STATIC) { // the still image shows all three adjustments at the end of December
        plot.replaceChildren(legend([['cf-area', 'var(--cf-cash)', 'Cash paid or received'], ['cf-area', 'var(--cf-income)', 'Expense or revenue'], ['cf-dash cf-box', '', 'Later month']]), ...names.map((n) => put(picture(n), { style: 'margin-top:14px' })));
        return;
      }
      plot.replaceChildren(legend([['cf-area', 'var(--cf-cash)', name === 'subscription' ? 'Cash received' : 'Cash paid'], ['cf-area', 'var(--cf-income)', name === 'subscription' ? 'Revenue' : 'Expense'], ['cf-dash cf-box', '', 'Later month']]), picture(name));

      const left = now.left, months = (n) => word(n) + (n === 1 ? ' month' : ' months'), cap = (t) => t[0].toUpperCase() + t.slice(1);
      const so = `Cash ${name === 'subscription' ? 'received' : 'paid'} so far is ${usd(now.cash)}. ${w.income} so far is ${usd(now.income)}. `;
      say.textContent = so + {
        insurance: () => left ? `${cap(months(left))} of coverage ${left === 1 ? 'remains' : 'remain'}, so part of the payment is still an asset.` : 'All three months are used, and no more cash was paid.',
        subscription: () => left ? `Campus Curb still owes ${months(left)} of service, so part of the receipt is still a liability.` : 'All four months of service are done, and no more cash arrived.',
        interest: () => at === 6 ? 'The first payment covers all six months at once.' : `${cap(months(now.months))} of interest ${now.months === 1 ? 'has' : 'have'} built up. Campus Curb owes it even though no cash has moved.`,
      }[name]();
      data.set(table(['Date', w.cash, w.income], MONTHS.map((mo, i) => [i === 6 ? 'June 1' : LONG[i], usd(i === it.paidAt ? it.cash : 0), i < it.months ? usd(it.monthly) : '$0'])));
    };
    return draw;
  };

  // ---------- three amounts for the same scooters ----------
  FIGURES.amounts = (root) => {
    const plot = h('div', { class: 'cf-plot' });
    root.append(plot);
    const ink = 'var(--cf-ink-3)';
    const sheet = (x, y, kids) => s('g', { transform: `translate(${x} ${y})`, fill: 'none', stroke: ink, 'stroke-width': 2.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
      [s('path', { d: 'M-17 -22H9L17 -14V22H-17Z', fill: 'var(--cf-paper)' })].concat(kids));
    const invoice = (x, y) => sheet(x, y, [s('path', { d: 'M-10 -11H2M-10 -3H10M-10 5H10' }), s('path', { d: 'M1 14H10', stroke: 'var(--cf-ink)', 'stroke-width': 3.4 })]);
    const offer = (x, y) => sheet(x, y, [s('path', { d: 'M-10 -11H2M-10 -3H10' }), s('path', { d: 'M-10 13C-7 3 -4 5 -5 11S0 14 2 8S6 12 10 10', stroke: 'var(--cf-ask)' })]);
    const forecast = (x, y) => sheet(x, y, [s('path', { d: 'M-10 -8V14H11' }), s('path', { d: 'M-6 9L0 3L4 6L11 -5', stroke: 'var(--cf-value)', 'stroke-dasharray': '4 4' })]);
    const PANELS = [
      { title: 'Carrying amount', amount: 3500, color: 'var(--cf-ink-3)', icon: invoice, what: ['Acquisition cost not yet', 'allocated to expense'], needs: ['Purchase invoice and', 'depreciation policy'] },
      { title: 'Documented offer', amount: 3200, color: 'var(--cf-ask)', icon: offer, what: ['Proceeds if accepted,', 'before any selling costs'], needs: ['Written offer and', 'its terms'] },
      { title: 'Founders’ estimate', amount: 4200, color: 'var(--cf-value)', icon: forecast, what: ['Value from continued use', 'under their assumptions'], needs: ['Forecast, its assumptions,', 'and the discount rate'] },
    ];
    return (W) => {
      const wide = W >= 600, gap = 14, pw = wide ? (W - 2 * gap) / 3 : W, ph = 292, top = 78, H = top + (wide ? ph : 3 * ph + 2 * gap);
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': ALT.amounts });
      const mid = W / 2;
      [-1, 0, 1].forEach((i) => svg.append(scooter(mid - 17 + i * 44, 0, 1.2)));
      svg.append(text(mid, 52, 'The same scooters, one month after purchase', 'cf-strong', 'middle'));
      if (wide) PANELS.forEach((p, i) => svg.append(s('path', { d: `M${mid} 60V68H${i * (pw + gap) + pw / 2}V${top}`, fill: 'none', stroke: 'var(--cf-line)', 'stroke-width': 1.5 })));
      PANELS.forEach((p, i) => {
        const g = s('g', { transform: wide ? `translate(${i * (pw + gap)} ${top})` : `translate(0 ${top + i * (ph + gap)})` }), c = pw / 2, full = pw - 32;
        g.append(s('rect', { width: pw, height: ph, rx: 8, fill: 'var(--cf-panel)' }), text(c, 28, p.title, 'cf-strong', 'middle'));
        g.append(s('text', { x: c, y: 64, 'text-anchor': 'middle', class: 'cf-num', style: 'font-size:27px' }, usd(p.amount)));
        g.append(s('rect', { x: 16, y: 78, width: full, height: 10, rx: 3, fill: 'var(--cf-grid)' }), s('rect', { x: 16, y: 78, width: full * p.amount / 4200, height: 10, rx: 3, fill: p.color }));
        p.what.forEach((t, k) => g.append(text(c, 114 + k * 19, t, '', 'middle')));
        g.append(line(16, 148, pw - 16, 148, 'var(--cf-line)', 1), text(c, 172, 'Evidence', 'cf-strong', 'middle'), p.icon(c, 208), text(c, 255, p.needs[0], '', 'middle'), text(c, 274, p.needs[1], '', 'middle'));
        svg.append(g);
      });
      plot.replaceChildren(svg);
    };
  };
  ALT.amounts = 'Three panels for the same scooters, one month after purchase. '
    + 'The carrying amount is $3,500. It is the acquisition cost not yet allocated to expense, and its evidence is the purchase invoice and the depreciation policy. '
    + 'The documented offer is $3,200. It is the proceeds if this offer is accepted, before any selling costs, and its evidence is the written offer and its terms. '
    + 'The founders’ estimate is $4,200. It is the value from continued use under their assumptions, and its evidence is the forecast, its assumptions, and the discount rate.';

  // ---------- one $660 receipt, two parts ----------
  FIGURES.receipt = (root) => {
    const plot = h('div', { class: 'cf-plot' }), m = receipts();
    root.append(plot);
    return (W) => {
      const X = (v) => v / m.cash * W, group = 142, H = 2 * group - 14;
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': ALT.receipt });
      m.years.forEach((p, i) => {
        const y = i * group, cut = X(p.capital);
        svg.append(text(0, y + 16, `End of Year ${i + 1}: ${usd(m.cash)} of cash received`, 'cf-strong'));
        svg.append(s('rect', { x: 0, y: y + 27, width: W, height: 10, rx: 3, fill: 'var(--cf-cash)' }));
        svg.append(s('rect', { x: 0, y: y + 42, width: cut - 1.5, height: 38, rx: 3, fill: 'var(--cf-value)' }), s('rect', { x: cut + 1.5, y: y + 42, width: W - cut - 1.5, height: 38, rx: 3, fill: 'var(--cf-income)' }));
        svg.append(text(0, y + 101, usd(p.capital, 2), 'cf-num'), text(0, y + 120, 'capital recovered', ''), text(W, y + 101, usd(p.income, 2), 'cf-num', 'end'), text(W, y + 120, 'income', '', 'end'));
      });
      plot.replaceChildren(legend([['cf-area', 'var(--cf-cash)', 'Cash received'], ['cf-area', 'var(--cf-value)', 'Capital recovered'], ['cf-area', 'var(--cf-income)', 'Economic income']]), svg);
    };
  };
  ALT.receipt = 'Two $660 cash receipts drawn to scale, each split into two parts. '
    + 'Year 1: $545.45 is capital recovered and $114.55 is income. Year 2: $600.00 is capital recovered and $60.00 is income.';

  // ---------- change the payout ----------
  // Only the three payouts worked in the chapter.
  FIGURES.payout = (root) => {
    const PAID = [660, 500, 0];
    let paid = 500, W = 0;
    const plot = h('div', { class: 'cf-plot' }), say = h('p', { class: 'cf-say', 'aria-live': 'polite' }), data = dataBox();
    root.append(
      h('p', { class: 'cf-prompt' }, 'Before you change the payout, predict which of the three bars will change length.'),
      h('div', { class: 'cf-controls' }, steps('Payout to the owner', ['Pay out all $660', 'Pay out $500', 'Pay out nothing'], 1, (i) => { paid = PAID[i]; draw(W); })),
      plot, say, data.node);

    const draw = (width) => {
      W = width; if (!W) return;
      const m = payout(paid), X = (v) => v / 1260 * W, H = 254, bar = 30;
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `End of Year 1 after a payout of ${usd(paid)}. The delivery asset is ${usd(m.asset)} and cash is ${usd(m.cash)}, so total assets are ${usd(m.assets)}. Equity is ${usd(m.equity)}. Year 1 income is ${usd(m.income, 2)}.` });
      const block = (from, to, y, color) => s('rect', { x: X(from), y, width: Math.max(0, X(to - from)), height: bar, fill: color });
      svg.append(text(0, 16, 'Total assets: ' + usd(m.assets), 'cf-strong'), block(0, m.asset, 26, 'var(--cf-value)'));
      const parts = [['Delivery asset', m.asset, 0, m.asset], ['Cash', m.cash, m.asset, m.assets], ['Paid to owner', paid, m.assets, 1260]];
      if (m.cash) svg.append(block(m.asset, m.assets, 26, 'var(--cf-cash)'));
      if (paid) svg.append(s('rect', { x: X(m.assets) + 1.5, y: 26.75, width: X(paid) - 2.25, height: bar - 1.5, fill: 'none', stroke: 'var(--cf-ink-3)', 'stroke-width': 1.5, 'stroke-dasharray': '5 4' }));
      parts.filter((p) => p[1]).forEach(([name, v, a, b]) => svg.append(text(X((a + b) / 2), 76, usd(v), 'cf-strong', 'middle'), text(X((a + b) / 2), 95, name, '', 'middle')));
      svg.append(text(0, 132, 'Equity: ' + usd(m.equity), 'cf-strong'), block(0, m.equity, 142, 'var(--cf-value)'));
      svg.append(text(0, 206, 'Year 1 income: ' + usd(m.income, 2), 'cf-strong'), block(0, m.income, 216, 'var(--cf-income)'));
      plot.replaceChildren(legend([['cf-area', 'var(--cf-value)', 'Delivery asset, and equity'], ['cf-area', 'var(--cf-cash)', 'Cash kept'], ['cf-dash cf-box', '', 'Cash paid to the owner'], ['cf-area', 'var(--cf-income)', 'Income']]), svg);

      const sum = `Income is ${usd(paid)} + ${usd(m.assets)} − $1,145.45 = ${usd(m.income, 2)}.`;
      say.textContent = (paid === 660 ? 'The owner takes the full $660, so no cash is left. Total assets and equity are both $600. '
        : paid ? `The owner takes ${usd(paid)}, and ${usd(m.cash)} stays as cash. Total assets and equity are both $600 + ${usd(m.cash)} = ${usd(m.assets)}. `
          : 'The owner takes nothing, so all $660 stays as cash. Total assets and equity are both $600 + $660 = $1,260. ') + sum;
      const all = PAID.map(payout), row = (name, f) => [name].concat(all.map(f));
      data.set(table(['End of Year 1'].concat(PAID.map((v) => usd(v) + ' paid out')), [
        row('Cash', (q) => usd(q.cash)), row('Delivery asset', (q) => usd(q.asset)), row('Total assets', (q) => usd(q.assets)), row('Equity', (q) => usd(q.equity)), row('Year 1 income', (q) => usd(q.income, 2))]));
    };
    return draw;
  };

  // ---------- from records to four statements ----------
  FIGURES.statements = (root) => {
    const plot = h('div', { class: 'cf-plot' }), plain = 'var(--cf-ink-2)';
    root.append(plot);
    const CARDS = [
      { title: ['Balance sheet'], color: plain, ask: ['What resources and', 'obligations exist', 'at a date?'], eg: ['Cash, equipment,', 'unpaid wages,', 'and borrowing'] },
      { title: ['Income statement'], period: true, color: 'var(--cf-income)', ask: ['What performance', 'is reported', 'over a period?'], eg: ['Delivery revenue', 'and operating', 'expenses'] },
      { title: ['Statement of', 'cash flows'], period: true, color: 'var(--cf-cash)', ask: ['Where did cash', 'come from, and', 'where did it go?'], eg: ['Customer receipts,', 'equipment purchases,', 'and borrowing'] },
      { title: ['Statement of', 'changes in equity'], period: true, color: plain, ask: ['Why did owners’', 'recorded claims', 'change?'], eg: ['Contributions,', 'income or loss,', 'and distributions'] },
    ];
    return (W) => {
      const wide = W >= 660, cols = wide ? 4 : 2, gap = 12, pw = (W - (cols - 1) * gap) / cols, ph = 254, mid = W / 2;
      const bandH = 62, top = bandH + 26, rows = 4 / cols, notesY = top + rows * ph + (rows - 1) * gap + gap, notesH = wide ? 80 : 99, H = notesY + notesH;
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': ALT.statements });
      const lines = (g, x, y, list, cls) => list.forEach((t, k) => g.append(text(x, y + k * 19, t, cls || '', 'middle')));
      // one set of records feeds all four
      svg.append(s('rect', { x: 0.75, y: 0.75, width: W - 1.5, height: bandH - 1.5, rx: 8, fill: 'none', stroke: 'var(--cf-ink-3)', 'stroke-width': 1.5 }));
      lines(svg, mid, 26, ['Campus Curb’s records'], 'cf-strong'); lines(svg, mid, 46, ['Deliveries, purchases, wages, and borrowing']);
      if (wide) svg.append(scooter(mid - 236, 16, 1.15), scooter(mid + 204, 16, 1.15));
      for (let i = 0; i < cols; i++) svg.append(s('path', { d: `M${mid} ${bandH}V${bandH + 12}H${i * (pw + gap) + pw / 2}V${top}`, fill: 'none', stroke: 'var(--cf-line)', 'stroke-width': 1.5 }));
      CARDS.forEach((p, i) => {
        const g = s('g', { transform: `translate(${(i % cols) * (pw + gap)} ${top + Math.floor(i / cols) * (ph + gap)})` }), c = pw / 2, a = 24, b = pw - 24, y = 72;
        g.append(s('rect', { width: pw, height: ph, rx: 8, fill: 'var(--cf-panel)' }));
        lines(g, c, p.title.length > 1 ? 26 : 35, p.title, 'cf-strong');
        g.append(line(a, y, b, y, 'var(--cf-line)', 2), line(a, y - 7, a, y + 7, 'var(--cf-ink-3)', 2), line(b, y - 7, b, y + 7, 'var(--cf-ink-3)', 2));
        g.append(p.period ? line(a + 1, y, b - 1, y, p.color, 8) : s('circle', { cx: b, cy: y, r: 7.5, fill: p.color, stroke: 'var(--cf-panel)', 'stroke-width': 2 }));
        g.append(text(c, y + 25, p.period ? 'over a period' : 'on one date', 'cf-tick', 'middle'));
        lines(g, c, 127, p.ask, 'cf-question'); g.append(line(16, 180, pw - 16, 180, 'var(--cf-line)', 1)); lines(g, c, 203, p.eg);
        svg.append(g);
      });
      svg.append(s('rect', { x: 0, y: notesY, width: W, height: notesH, rx: 8, fill: 'var(--cf-panel)' }));
      lines(svg, mid, notesY + 24, ['Notes to all four statements'], 'cf-strong');
      const q = wide ? ['What do the numbers mean, and what qualifications matter?'] : ['What do the numbers mean, and', 'what qualifications matter?'];
      lines(svg, mid, notesY + 44, q, 'cf-question'); lines(svg, mid, notesY + 44 + q.length * 19 + 2, ['Methods, commitments, and uncertainty']);
      plot.replaceChildren(svg);
    };
  };
  ALT.statements = 'One set of Campus Curb records feeds four statements, and each answers a question. '
    + 'Balance sheet, on one date: what resources and obligations exist? '
    + 'Income statement, over a period: what performance is reported? '
    + 'Statement of cash flows, over a period: where did cash come from, and where did it go? '
    + 'Statement of changes in equity, over a period: why did owners’ recorded claims change? '
    + 'Notes run under all four: what do the numbers mean, and what qualifications matter?';

  // ---------- one transaction through the template ----------
  FIGURES.template = (root) => {
    let at = STATIC ? 6 : 0, W = 0;
    const plot = h('div', { class: 'cf-plot' }), say = h('p', { class: 'cf-say', 'aria-live': 'polite' }), data = dataBox();
    const names = EVENTS.map((e) => e.name);
    root.append(
      h('p', { class: 'cf-prompt' }, 'Before you choose an event, predict which parts of the template it will change, and whether each one goes up or down.'),
      h('div', { class: 'cf-controls' }, menu('Event', [['December transactions', names.slice(0, 6)], ['Adjustments worked in Chapter 5', names.slice(6)]], at, (i) => { at = i; draw(W); })),
      plot, say, data.node);

    const draw = (width) => {
      W = width; if (!W) return;
      const m = template(at), wide = W >= 640, op = 30, pw = wide ? (W - 2 * op) / 3 : W, inset = wide ? 0 : 28, low = wide ? pw : W - inset;
      const PARTS = {
        assets: { title: 'Assets', net: m.assets, rows: m.a }, liabilities: { title: 'Liabilities', net: m.liabilities, rows: m.l }, equity: { title: 'Equity', net: m.equity, rows: m.e },
        cash: { title: 'Cash flow', net: m.cash, rows: m.cash ? [[m.kind, m.cash]] : [], color: 'var(--cf-cash)' },
        income: { title: 'Income', net: m.income, rows: [['Revenue', m.revenue], ['Expense', m.expense]].filter((r) => r[1]), color: 'var(--cf-income)' },
      };
      const tall = 84, short = 62, Y = wide ? { assets: 0, liabilities: 0, equity: 0, cash: 122, income: 122 } : { assets: 0, cash: 98, liabilities: 192, equity: 286, income: 362 };
      const Xs = { assets: 0, liabilities: wide ? pw + op : 0, equity: wide ? 2 * (pw + op) : 0, cash: inset, income: wide ? 2 * (pw + op) : inset }, H = wide ? 122 + short + 2 : 362 + short + 36;
      const words = (p) => `${p.title}: ` + (p.rows.length ? p.rows.map(([n, v]) => `${n} ${signed(v)}`).join(', ') + (p.rows.length > 1 ? `, net ${signed(p.net)}` : '') : 'no change') + '.';
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${m.name}. ` + Object.values(PARTS).map(words).join(' ') });
      const link = (from, to, label, on) => { // the lower part explains one line of the part above it
        const x = wide ? Xs[from] + 24 : 14, y1 = Y[from] + (wide || from === 'assets' ? tall : short), y2 = Y[to];
        svg.append(wide ? line(x, y1, x, y2, on ? 'var(--cf-ink-3)' : 'var(--cf-line)', on ? 2 : 1.5) : s('path', { d: `M${x} ${y1}V${y2 + 20}H${inset}`, fill: 'none', stroke: on ? 'var(--cf-ink-3)' : 'var(--cf-line)', 'stroke-width': on ? 2 : 1.5 }));
        if (wide && on) svg.append(text(x + 10, (y1 + y2) / 2 + 5, label, ''));
      };
      link('assets', 'cash', 'explains the change in cash', !!m.cash); link('equity', 'income', 'explains the change', !!m.income);
      for (const k in PARTS) {
        const p = PARTS[k], on = p.rows.length > 0, x = Xs[k], y = Y[k], w = k === 'cash' || k === 'income' ? low : pw, ht = k === 'assets' || (wide && !p.color) ? tall : short;
        svg.append(s('rect', Object.assign({ x: x + 0.75, y: y + 0.75, width: w - 1.5, height: ht - 1.5, rx: 6, fill: on ? 'var(--cf-panel)' : 'var(--cf-paper)', stroke: on ? 'var(--cf-ink-3)' : 'var(--cf-line)', 'stroke-width': 1.5 }, on ? {} : { 'stroke-dasharray': '5 5' })));
        if (on && p.color) svg.append(s('rect', { x: x + 6, y: y + 9, width: 5, height: ht - 18, rx: 2, fill: p.color }));
        svg.append(text(x + 18, y + 25, p.title, on ? 'cf-strong' : ''), text(x + w - 14, y + 25, on ? signed(p.net) : 'no change', on ? 'cf-num' : 'cf-tick', 'end'));
        p.rows.forEach(([n, v], i) => svg.append(text(x + 18, y + 48 + i * 20, n, ''), text(x + w - 14, y + 48 + i * 20, signed(v), '', 'end')));
      }
      const sum = `${signed(m.assets)} = ${signed(m.liabilities)} ${m.equity < 0 ? '−' : '+'} ${Math.abs(m.equity).toLocaleString('en-US')}`;
      if (wide) svg.append(text(pw + op / 2, 48, '=', 'cf-num', 'middle'), text(2 * pw + 1.5 * op, 48, '+', 'cf-num', 'middle'), text(W / 2, 148, 'Check', 'cf-strong', 'middle'), text(W / 2, 171, sum, '', 'middle'));
      else svg.append(text(W / 2, 182, '=', 'cf-num', 'middle'), text(W / 2, 276, '+', 'cf-num', 'middle'), text(0, H - 8, 'Check: ' + sum, 'cf-strong'));
      plot.replaceChildren(legend([['cf-area', 'var(--cf-cash)', 'Cash flow'], ['cf-area', 'var(--cf-income)', 'Income'], ['cf-dash cf-box', '', 'No change']]), svg);

      say.textContent = m.say;
      data.set(table(['Part of the template', 'What changes', 'Change'], Object.values(PARTS).flatMap((p) => p.rows.length ? p.rows.map(([n, v]) => [p.title, n, signed(v)]) : [[p.title, 'Nothing', '0']])));
    };
    return draw;
  };

  // ---------- a bond's carrying amount ----------
  // Extends the Chapter 2 value graph: the same curve, with a cash coupon at the end of each year.
  FIGURES.bond = (root) => {
    const COUPONS = [0.04, 0.06, 0.08];
    let coupon = 0.04, t = STATIC ? 1 : 0, W = 0, geo = null;
    const plot = h('div', { class: 'cf-plot' }), say = h('p', { class: 'cf-say', 'aria-live': 'polite' }), data = dataBox();
    const when = (v) => v ? `End of Year ${v}, after the coupon` : 'At issue';
    const date = slider({ label: 'Date', min: 0, max: 3, step: 1, value: t, format: when, change: (v) => { t = v; draw(W); } });
    root.append(
      h('p', { class: 'cf-prompt' }, 'Before you move the date, predict whether paying an $800 coupon every year makes the debt rise or fall. Then predict what an 8% coupon does, and check.'),
      h('div', { class: 'cf-controls cf-two' }, [date.node, choices('Annual coupon', ['4%', '6%', '8%'], 0, (i) => { coupon = COUPONS[i]; draw(W); })]), plot, say, data.node);

    const draw = (width) => {
      W = width; if (!W) return;
      const m = bond(coupon), wide = W >= 560, H = wide ? 372 : 404, L = 66, R = W - (wide ? 116 : 76), T = wide ? 56 : 88, B = H - 38, lo = 18000, hi = STATIC ? 21500 : 22500;
      const X = (v) => L + v / 3 * (R - L), Y = (v) => B - (v - lo) / (hi - lo) * (B - T), rate = Math.round(coupon * 100) + '%';
      const now = t ? m.years[t - 1] : null, owed = now ? now.close : m.price;
      geo = { L, R };
      const curve = (k) => { const p = []; for (let i = 0; i <= 24; i++) p.push([X(k + i / 24), Y(m.years[k].open * Math.pow(1.06, i / 24))]); return p; };
      const track = (n) => { let p = []; for (let k = 0; k < n; k++) p = p.concat(curve(k), [[X(k + 1), Y(m.years[k].close)]]); return p; };
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', style: 'touch-action:pan-y;cursor:ew-resize', 'aria-label': `Carrying amount of a three-year, $20,000 bond with a ${rate} coupon, issued for ${usd(m.price, 2)} at a 6% market yield. ${when(t)}: ${usd(owed, 2)}.`
        + (now ? ` During Year ${t}, interest expense was ${usd(now.interest, 2)} and the cash coupon was ${usd(m.cash, 2)}.` : '') + ' It is $20,000 at the end of Year 3.' });
      [18000, 19000, 20000, 21000, 22000].forEach((v) => svg.append(line(L, Y(v), R, Y(v), 'var(--cf-grid)', 1), text(L - 10, Y(v) + 5, usd(v), 'cf-tick', 'end')));
      svg.append(line(L, B, R, B, 'var(--cf-line)', 1));
      ['Issue', 'Year 1', 'Year 2', 'Year 3'].forEach((d, i) => svg.append(line(X(i), B, X(i), B + 6, 'var(--cf-ink-3)', 1), text(X(i), B + 24, (wide && i ? 'End of ' : '') + d, 'cf-tick', i ? 'middle' : 'start')));
      for (let k = 0; k < t; k++) svg.append(s('path', { d: path(curve(k).concat([[X(k + 1), Y(m.years[k].open)]])) + 'Z', fill: 'var(--cf-income-soft)' }), line(X(k), Y(m.years[k].open), X(k + 1), Y(m.years[k].open), 'var(--cf-ink-3)', 1));
      svg.append(line(L, Y(20000), R, Y(20000), 'var(--cf-ink-3)', 1.5, { 'stroke-dasharray': '6 4' }));
      svg.append(s('path', { d: path(track(3)), fill: 'none', stroke: 'var(--cf-value)', 'stroke-width': 2, 'stroke-linejoin': 'round', opacity: 0.45 }));
      if (t) svg.append(s('path', { d: path(track(t)), fill: 'none', stroke: 'var(--cf-value)', 'stroke-width': 4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
      for (let k = 0; k < t; k++) {
        const y = m.years[k], peak = Y(y.open + y.interest);
        svg.append(line(X(k + 1) - 4, Y(y.open), X(k + 1) - 4, peak, 'var(--cf-income)', 5), line(X(k + 1) + 3, peak, X(k + 1) + 3, Y(y.close), 'var(--cf-cash)', 6));
        if (k + 1 < t) svg.append(s('circle', { cx: X(k + 1), cy: Y(y.close), r: 5, fill: 'var(--cf-value)', stroke: 'var(--cf-paper)', 'stroke-width': 2 }));
      }
      svg.append(s('circle', { cx: X(3), cy: Y(20000), r: 7, fill: 'var(--cf-cash)', stroke: 'var(--cf-paper)', 'stroke-width': 2 }));
      svg.append(text(X(3) + 14, Y(20000) + 1, '$20,000', 'cf-strong'), text(X(3) + 14, Y(20000) + 19, wide ? 'principal is due' : 'principal', ''));
      if (t < 3) svg.append(s('circle', { cx: X(t), cy: Y(owed), r: 9, fill: 'var(--cf-value)', stroke: 'var(--cf-paper)', 'stroke-width': 2 }));
      const moved = now && Math.abs(now.change) > 0.004 ? `${now.change > 0 ? 'up' : 'down'} ${usd(Math.abs(now.change), 2)}` : 'no change';
      if (wide) {
        const last = t === 3, lx = last ? X(3) + 2 : t ? X(t) : X(0) + 6, side = last ? 'end' : t ? 'middle' : 'start', gap = Y(20000) - Y(owed);
        let ly = Math.max(Y(owed) + 30, now ? Y(now.open) + 24 : 0);
        if (gap > 2 && gap < 56) ly = Math.max(ly, Y(20000) + 24); // clear the face-value line when a premium bond sits just above it
        svg.append(text(lx, ly, usd(owed, 2), 'cf-num cf-halo', side), text(lx, ly + 20, now ? `${moved} in Year ${t}` : 'issue price', 'cf-halo', side));
        if (now) {
          const top = Y(now.open + now.interest);
          svg.append(text(X(t) + 2, top - 26, '+' + usd(now.interest, 2), 'cf-strong cf-halo', 'end'), text(X(t) + 2, top - 8, 'interest expense', 'cf-halo', 'end'));
          svg.append(text(X(t) + 14, top - 26, '−' + usd(m.cash, 2), 'cf-strong cf-halo'), text(X(t) + 14, top - 8, 'cash coupon', 'cf-halo'));
        }
      } else { // the years are too narrow for labels on a phone, so the numbers sit above the drawing
        svg.append(text(0, 16, now ? `Carrying amount, end of Year ${t}` : 'Issue price', ''), text(0, 41, usd(owed, 2), 'cf-num'));
        if (now) svg.append(text(0, 64, `+${usd(now.interest, 2)} interest, −${usd(m.cash, 2)} coupon`, ''));
      }
      plot.replaceChildren(legend([['', 'var(--cf-value)', 'Carrying amount'], ['cf-area', 'var(--cf-income)', 'Interest expense'], ['cf-area', 'var(--cf-cash)', 'Cash paid'], ['cf-rule cf-broken', 'var(--cf-ink-3)', 'Face value']]), svg);

      const par = coupon === 0.06, up = coupon < 0.06;
      say.textContent = t === 0
        ? `The bond pays ${usd(m.cash)} a year, and buyers want 6%. ` + (par ? 'The coupon is also 6%, so they pay exactly $20,000.' : `They pay ${usd(m.price, 2)}, which is ${usd(Math.abs(20000 - m.price), 2)} ${up ? 'less' : 'more'} than face value. The bond sells at a ${up ? 'discount' : 'premium'}.`)
        : `In Year ${t}, interest expense is ${usd(now.open, 2)} × 6% = ${usd(now.interest, 2)}, and the coupon is ${usd(m.cash, 2)}. `
          + (par ? 'The coupon covers all of the interest, so the debt stays at $20,000.' : up ? `The coupon does not cover all of the interest, so the debt rises by ${usd(now.change, 2)}.` : `The coupon is larger than the interest, so the debt falls by ${usd(-now.change, 2)}.`)
          + (t === 3 && !par ? ' It now equals the $20,000 that the firm must repay.' : '');
      data.set(table(['Year', 'Opening carrying amount', 'Interest expense at 6%', 'Cash coupon', 'Change', 'Ending carrying amount'],
        m.years.map((y, i) => [String(i + 1), usd(y.open, 2), usd(y.interest, 2), usd(m.cash, 2), usd(Math.abs(y.change) < 0.005 ? 0 : y.change, 2), usd(y.close, 2)])));
    };
    drag(plot, (px) => { const v = geo ? clamp(Math.round((px * W - geo.L) / (geo.R - geo.L) * 3), 0, 3) : t; if (v !== t) { t = v; date.set(v); draw(W); } });
    return draw;
  };

  // ---------- room under a covenant ----------
  // Contract X only. Debt and adjusted EBITDA stay near the two cases worked in the chapter.
  FIGURES.covenant = (root) => {
    let debt = 80, earn = 26, W = 0;
    const plot = h('div', { class: 'cf-plot' }), say = h('p', { class: 'cf-say', 'aria-live': 'polite' }), data = dataBox();
    const mil = (v) => usd(v, Number.isInteger(v) ? 0 : 2) + ' million', ratio = (v) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(2), plus = (v) => (v > 0 ? '+' : '') + ratio(v);
    const owes = slider({ label: 'Debt', min: 74, max: 86, step: 1, value: debt, format: mil, change: (v) => { debt = v; draw(W); } });
    const earns = slider({ label: 'Adjusted EBITDA', min: 16, max: 28, step: 1, value: earn, format: mil, change: (v) => { earn = v; draw(W); } });
    root.append(
      h('p', { class: 'cf-prompt' }, 'Keep debt at $80 million. Before you lower adjusted EBITDA, predict how far it can fall before the firm fails the test. Then set it to $19 million and predict how much debt the firm must repay.'),
      h('div', { class: 'cf-controls cf-two' }, [earns.node, owes.node]), plot, say, data.node);

    const picture = (d, e) => {
      const m = covenant(d, e), wide = W >= 560, X = (v) => v / 114 * W, bar = 32, H = wide ? 190 : 214;
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Debt is ${mil(d)}. The limit is four times adjusted EBITDA of ${mil(e)}, or ${mil(m.limit)}. The ratio is ${ratio(m.ratio)} and slack is ${plus(m.slack)}. ${m.room >= 0 ? `The firm complies, with ${mil(m.room)} of debt headroom.` : `The firm fails the test, with debt ${mil(-m.room)} over the limit.`}` });
      const cut = X(m.limit), end = X(d), over = m.room < 0;
      svg.append(text(0, 16, `Debt: ${mil(d)}`, 'cf-strong'));
      svg.append(s('rect', { x: 0, y: 26, width: Math.min(end, cut), height: bar, fill: 'var(--cf-ink-3)' }));
      if (over) svg.append(s('rect', { x: cut + 4, y: 26, width: Math.max(0, end - cut - 4), height: bar, fill: 'var(--cf-ink)' }));
      if (m.room > 0) svg.append(s('rect', { x: end + 1, y: 26.75, width: cut - end - 1.75, height: bar - 1.5, fill: 'none', stroke: 'var(--cf-ink-3)', 'stroke-width': 1.5, 'stroke-dasharray': '5 4' }));
      for (let i = 0; i < 4; i++) { // the limit is four blocks of adjusted EBITDA, laid end to end
        const a = X(i * e), w = X(e) - 2;
        svg.append(s('rect', { x: a + (i ? 1 : 0), y: 66, width: w + (i ? 0 : 1), height: bar, fill: 'var(--cf-income)' }), s('text', { x: a + X(e) / 2, y: 87, 'text-anchor': 'middle', style: 'fill:var(--cf-paper);font-weight:700' }, usd(e) + 'M'));
      }
      svg.append(line(cut, 22, cut, 102, 'var(--cf-ink)', 3));
      svg.append(text(W, 16, over ? `${mil(-m.room)} over the limit` : m.room ? `${mil(m.room)} of headroom` : 'exactly at the limit', 'cf-strong', 'end'));
      svg.append(text(0, 124, `Limit: 4.00 × ${mil(e)}${wide ? ' of adjusted EBITDA' : ''} = ${mil(m.limit)}`, 'cf-strong'));
      const facts = [['Ratio', ratio(m.ratio)], ['Slack', plus(m.slack)], ['Test', over ? 'Fails' : 'Complies']], top = wide ? 150 : 158, col = W / 3;
      svg.append(line(0, top - 12, W, top - 12, 'var(--cf-line)', 1));
      facts.forEach(([name, v], i) => svg.append(text(i * col, top + 10, name, ''), text(i * col, top + 32, v, 'cf-num')));
      return svg;
    };
    const draw = (width) => {
      W = width; if (!W) return;
      const m = covenant(debt, earn), key = legend([['cf-area', 'var(--cf-ink-3)', 'Debt'], ['cf-area', 'var(--cf-income)', 'Adjusted EBITDA, four times'], ['cf-bar', 'var(--cf-ink)', 'Limit']]);
      if (STATIC) { // the still image shows the two cases worked in the text
        plot.replaceChildren(key, picture(80, 26), put(picture(80, 19), { style: 'margin-top:26px' }));
        return;
      }
      plot.replaceChildren(key, picture(debt, earn));
      const sum = `${mil(debt)} ÷ ${mil(earn)} = ${ratio(m.ratio)}`;
      say.textContent = m.room > 0 ? `${sum}, so the firm complies. Slack is 4.00 − ${ratio(m.ratio)} = ${plus(m.slack)}. At this EBITDA, debt could rise by ${mil(m.room)} before it reaches the limit.`
        : m.room === 0 ? `${sum}. Debt is exactly at the limit, so slack is 0.00 and the firm still complies. Any more debt, or any less EBITDA, would fail the test.`
          : `${sum}, so the firm fails the test. Slack is 4.00 − ${ratio(m.ratio)} = ${plus(m.slack)}. At this EBITDA, repaying ${mil(-m.room)} would reach the limit. With this debt instead, adjusted EBITDA would have to be ${mil(m.needed)}.`;
      data.set(table(['Contract X', 'Amount'], [['Debt', mil(debt)], ['Adjusted EBITDA', mil(earn)], ['Ratio', ratio(m.ratio)], ['Maximum ratio', '4.00'], ['Slack', plus(m.slack)], ['Debt at the limit', mil(m.limit)], [m.room < 0 ? 'Debt over the limit' : 'Debt headroom', mil(Math.abs(m.room))]]));
    };
    return draw;
  };

  // ---------- break-even and crossover ----------
  // Attendance moves in steps of 400, which reaches every case worked in the chapter.
  FIGURES.cvp = (root) => {
    const MOST = 12000, STEP = 400;
    let view = STATIC ? 2 : 0, q = MOST, W = 0, geo = null;
    const plot = h('div', { class: 'cf-plot' }), say = h('p', { class: 'cf-say', 'aria-live': 'polite' }), data = dataBox();
    const people = (v) => v.toLocaleString('en-US'), crowd = slider({ label: 'Attendance', min: 0, max: MOST, step: STEP, value: q, format: people, change: (v) => { q = v; draw(W); } });
    root.append(
      h('p', { class: 'cf-prompt' }, 'Look at one contract at a time, and then at both. Before you lower attendance from 12,000, predict which contract’s profit will fall faster.'),
      h('div', { class: 'cf-controls' }, [steps('Which contracts to draw', ['Contract A', 'Contract B', 'Both contracts'], view, (i) => { view = i; draw(W); }), crowd.node]), plot, say, data.node);

    const draw = (width) => {
      W = width; if (!W) return;
      const wide = W >= 560, a = contract('A', q), b = contract('B', q), both = view === 2, shown = both ? ['A', 'B'] : [view ? 'B' : 'A'];
      const L = 84, R = W - 12, T = 66, H = wide ? 392 : 372, B = H - 50, lo = -500000, hi = 900000, X = (v) => L + v / MOST * (R - L), Y = (v) => B - (v - lo) / (hi - lo) * (B - T), zero = Y(0);
      geo = { L, R };
      const now = { A: a, B: b }, at = q ? `At ${people(q)} attendees` : 'With no attendees', earns = (n) => `${n} ${now[n].profit < 0 ? 'loses' : 'earns'} ${usd(Math.abs(now[n].profit))}`;
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', style: 'touch-action:pan-y;cursor:ew-resize', 'aria-label': `Profit at each attendance from zero through 12,000. ${at}, ${shown.map((n) => 'contract ' + earns(n)).join(' and ')}. `
        + shown.map((n) => `Contract ${n} breaks even at ${people(now[n].even)}.`).join(' ') + (both ? ' Both contracts earn $650,000 at 10,000.' : '') });
      svg.append(text(0, 16, `Profit at ${people(q)} attendees`, ''));
      shown.forEach((n, i) => svg.append(text(i * (wide ? 170 : 160), 41, `${n}: ${usd(now[n].profit)}`, 'cf-num')));
      svg.append(s('rect', { x: L, y: zero, width: R - L, height: B - zero, fill: 'var(--cf-panel)' }));
      [-400000, 0, 400000, 800000].forEach((v) => svg.append(line(L, Y(v), R, Y(v), v ? 'var(--cf-grid)' : 'var(--cf-ink-3)', v ? 1 : 1.5), text(L - 10, Y(v) + 5, usd(v), 'cf-tick', 'end')));
      svg.append(line(L, B, R, B, 'var(--cf-line)', 1), text(R, B + 42, 'Attendees', 'cf-tick', 'end'));
      [0, 4000, 8000, 12000].forEach((v) => svg.append(line(X(v), B, X(v), B + 6, 'var(--cf-ink-3)', 1), text(X(v), B + 22, people(v), 'cf-tick', v === MOST ? 'end' : v ? 'middle' : 'start')));
      // The marker runs from zero to the profit, so its height is the profit. A small pointer shows the attendance.
      const ends = shown.map((n) => Y(now[n].profit)).concat([zero]);
      svg.append(line(X(q), Math.min(...ends), X(q), Math.max(...ends), 'var(--cf-ink)', 2), s('path', { d: `M${X(q)} ${B - 1}l-7 -11h14z`, fill: 'var(--cf-ink)' }));
      shown.forEach((n) => svg.append(line(X(0), Y(contract(n, 0).profit), X(MOST), Y(contract(n, MOST).profit), 'var(--cf-income)', 4, n === 'B' ? { 'stroke-dasharray': '11 6' } : { 'stroke-linecap': 'round' })));
      shown.forEach((n) => svg.append(s('circle', { cx: X(q), cy: Y(now[n].profit), r: 7, fill: 'var(--cf-income)', stroke: 'var(--cf-paper)', 'stroke-width': 2 })));
      const ring = (x, y) => s('circle', { cx: x, cy: y, r: 7, fill: 'var(--cf-paper)', stroke: 'var(--cf-ink)', 'stroke-width': 3 });
      if (view !== 1) { const x = X(a.even); svg.append(ring(x, zero), text(x + 8, zero + 26, 'A breaks even', 'cf-strong cf-halo'), text(x + 8, zero + 45, 'at ' + people(a.even), 'cf-halo')); }
      if (view !== 0) { const x = X(b.even), up = wide ? 34 : 48; svg.append(line(x, zero - 8, x, zero - up, 'var(--cf-ink-3)', 1.5), ring(x, zero), text(L + 6, zero - up - 25, 'B breaks even', 'cf-strong cf-halo'), text(L + 6, zero - up - 6, 'at ' + people(b.even), 'cf-halo')); }
      if (both) { const x = X(10000), y = Y(650000); svg.append(ring(x, y), text(x - 12, y - 27, 'Equal profit', 'cf-strong cf-halo', 'end'), text(x - 12, y - 8, '$650,000 at 10,000', 'cf-halo', 'end')); }
      plot.replaceChildren(legend([['cf-rule', 'var(--cf-income)', 'Contract A'], ['cf-rule cf-broken', 'var(--cf-income)', 'Contract B'], ['cf-ring', '', 'Break-even' + (both ? ' or equal profit' : '')]].filter((k, i) => both || i === view || i === 2)), svg);

      const gap = a.profit - b.profit, one = (n) => { const c = now[n]; return `${people(q)} × ${usd(c.unit)} − ${usd(c.fixed)} = ${c.profit < 0 ? 'a loss of ' : ''}${usd(Math.abs(c.profit))}.`; };
      say.textContent = both
        ? (gap === 0 ? 'At 10,000 attendees, both contracts earn $650,000. Equal profit is not zero profit.' : `${at}, ${earns('A')} and ${earns('B')}. ${gap > 0 ? 'A' : 'B'} comes out ${usd(Math.abs(gap))} ahead.`)
          + ' Each attendee adds $110 to A’s profit and $80 to B’s.'
        : (q ? '' : 'With no attendees, the fixed cost is still owed. ') + `Contract ${shown[0]}: ${one(shown[0])} It covers its fixed cost at ${people(now[shown[0]].even)} attendees.`;
      const row = (v, name) => [name || people(v), usd(contract('A', v).profit), usd(contract('B', v).profit)];
      data.set(table(['Attendees', 'Profit from A', 'Profit from B'], [0, 1875, 4091, 9600, 10000, 12000].concat([0, 1875, 4091, 9600, 10000, 12000].includes(q) ? [] : [q]).sort((x, y) => x - y).map((v) => row(v))));
    };
    drag(plot, (px) => { const v = geo ? clamp(Math.round((px * W - geo.L) / (geo.R - geo.L) * MOST / STEP) * STEP, 0, MOST) : q; if (v !== q) { q = v; crowd.set(v); draw(W); } });
    return draw;
  };

  // ---------- same total, new allocation ----------
  FIGURES.allocation = (root) => {
    let step = 0, W = 0;
    const plot = h('div', { class: 'cf-plot' }), say = h('p', { class: 'cf-say', 'aria-live': 'polite' }), data = dataBox(), mil = (v) => usd(v, 1) + ' million';
    root.append(
      h('p', { class: 'cf-prompt' }, 'Before each step, predict what will happen to each shop’s profit and to the company’s total.'),
      h('div', { class: 'cf-controls' }, steps('Allocation of shared costs', ['1. Before shared costs', '2. Allocate by revenue', '3. Allocate by floor space'], step, (i) => { step = i; draw(W); })), plot, say, data.node);

    const BY = [null, 'revenue', 'floor space'];
    const picture = (at, w) => {
      const m = allocation(at), X = (v) => v / 15 * w, bar = 30, group = 92, H = 3 * group + 8, g = s('g', {});
      const rows = [['Shop A', m.a, at ? `Charge: ${m.a.share}% of ${BY[at]}, ${mil(m.a.charge)}` : 'No charge yet'], ['Shop B', m.b, at ? `Charge: ${m.b.share}% of ${BY[at]}, ${mil(m.b.charge)}` : 'No charge yet'], ['Company', m.all, `Headquarters overhead: ${mil(m.all.charge)}`]];
      rows.forEach(([name, r, note], i) => {
        const y = i * group + (i === 2 ? 14 : 0);
        if (i === 2) g.append(line(0, y - 9, w, y - 9, 'var(--cf-line)', 1));
        g.append(text(0, y + 16, `${name}: ${mil(r.profit)} ${at || i === 2 ? 'of profit' : 'before shared costs'}`, 'cf-strong'));
        g.append(s('rect', { x: 0, y: y + 26, width: X(r.profit), height: bar, fill: 'var(--cf-income)' }));
        if (r.charge) g.append(s('rect', { x: X(r.profit) + 2, y: y + 26, width: X(r.charge) - 2, height: bar, fill: 'var(--cf-ink-3)' }));
        g.append(text(0, y + 75, note, ''));
      });
      const label = `${at ? 'Allocated by ' + BY[at] : 'Before shared costs'}. ` + rows.map(([n, r, t]) => `${n} has ${mil(r.profit)} of profit. ${t}.`).join(' ');
      return { g, H, label };
    };
    const key = () => legend([['cf-area', 'var(--cf-income)', 'Profit'], ['cf-area', 'var(--cf-ink-3)', 'Headquarters overhead']]);
    const draw = (width) => {
      W = width; if (!W) return;
      if (STATIC) { // the still image shows both bases side by side
        const gap = 30, w = (W - gap) / 2, l = picture(1, w), r = picture(2, w), svg = s('svg', { viewBox: `0 0 ${W} ${l.H + 34}`, role: 'img', 'aria-label': l.label + ' ' + r.label });
        svg.append(text(0, 18, 'Allocated by revenue', 'cf-num'), text(w + gap, 18, 'Allocated by floor space', 'cf-num'), put(l.g, { transform: 'translate(0 34)' }), put(r.g, { transform: `translate(${w + gap} 34)` }));
        plot.replaceChildren(key(), svg);
        return;
      }
      const m = allocation(step), p = picture(step, W);
      plot.replaceChildren(key(), s('svg', { viewBox: `0 0 ${W} ${p.H}`, role: 'img', 'aria-label': p.label }, p.g));
      const split = `Reported profits of ${mil(m.a.profit)} and ${mil(m.b.profit)} still add up to ${mil(m.all.profit)}.`;
      say.textContent = ['The two shops earn $8.0 million and $7.0 million before shared costs. Headquarters costs $4.0 million, so the company earns $11.0 million. No shop has been charged yet.',
        `Shop A brings in 60% of revenue, so its charge is ${mil(m.a.charge)}. Shop B is charged ${mil(m.b.charge)}. ${split}`,
        `Shop A uses 25% of the floor space, so its charge is ${mil(m.a.charge)}. Shop B is charged ${mil(m.b.charge)}. ${split}`][step];
      const all = [0, 1, 2].slice(0, step + 1).map(allocation), row = (name, f) => [name].concat(all.map(f));
      data.set(table(['$ millions', 'Before shared costs', 'By revenue', 'By floor space'].slice(0, step + 2), [
        row('Charge to Shop A', (v) => v.a.charge.toFixed(1)), row('Charge to Shop B', (v) => v.b.charge.toFixed(1)), row('Profit of Shop A', (v) => v.a.profit.toFixed(1)), row('Profit of Shop B', (v) => v.b.profit.toFixed(1)), row('Profit of the company', (v) => v.all.profit.toFixed(1))]));
    };
    return draw;
  };

  // ---------- ROI and residual income ----------
  // Width is assets and height is return, so area is profit. Only the chapter's 14% project is offered.
  FIGURES.roi = (root) => {
    let step = STATIC ? 3 : 0, W = 0;
    const plot = h('div', { class: 'cf-plot' }), say = h('p', { class: 'cf-say', 'aria-live': 'polite' }), data = dataBox(), was = measures(false), now = measures(true), pct = (v) => +(v * 100).toFixed(1) + '%';
    root.append(
      h('p', { class: 'cf-prompt' }, 'After step 2, predict whether ROI will rise or fall. Then make a separate prediction for residual income (RI).'),
      h('div', { class: 'cf-controls' }, steps('Steps', ['1. The division', '2. Add the project', '3. What is ROI now?', '4. What is RI now?'], step, (i) => { step = i; draw(W); })), plot, say, data.node);

    const draw = (width) => {
      W = width; if (!W) return;
      const wide = W >= 560, L = 48, R = W - (wide ? 12 : 16), T = 74, H = 376, B = H - 50, X = (v) => L + v / 260 * (R - L), Y = (v) => B - v / 0.22 * (B - T), rate = 0.10;
      const roiKnown = step !== 1, riKnown = step === 0 || step === 3, m = step ? now : was;
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `The division earns 20% on $200 million of assets.` + (step ? ' The project earns 14% on $50 million.' : '') + ` The capital charge is 10%.` + (roiKnown ? ` ROI is ${pct(m.roi)}.` : '') + (riKnown ? ` Residual income is ${usd(m.ri)} million.` : '') });
      const rect = (a, b, c, d, fill, extra) => s('rect', Object.assign({ x: X(a), y: Y(d), width: X(b) - X(a), height: Y(c) - Y(d), fill }, extra));
      svg.append(text(0, 16, 'ROI', ''), text(0, 41, roiKnown ? pct(m.roi) : '?', 'cf-num'), text(110, 16, 'Residual income', ''), text(110, 41, riKnown ? `${usd(m.ri)} million` : '?', 'cf-num'));
      [0, 0.1, 0.2].forEach((v) => svg.append(line(L, Y(v), R, Y(v), 'var(--cf-grid)', 1), text(L - 10, Y(v) + 5, pct(v), 'cf-tick', 'end')));
      const parts = [[0, 200, 0.20]].concat(step ? [[200, 250, 0.14]] : []);
      parts.forEach(([a, b, top]) => {
        svg.append(rect(a, b, 0, top, 'var(--cf-income-soft)'));
        if (riKnown) svg.append(rect(a, b, rate, top, 'var(--cf-income)'));
        svg.append(rect(a, b, 0, top, 'none', { stroke: 'var(--cf-income)', 'stroke-width': 2 }));
      });
      svg.append(line(L, B, R, B, 'var(--cf-line)', 1), line(L, Y(rate), R, Y(rate), 'var(--cf-ink)', 2, { 'stroke-dasharray': '6 4' }));
      const mid = X(100), pm = X(225), white = 'fill:var(--cf-paper)';
      svg.append(text(mid, Y(0.055), 'Division: 20%', 'cf-strong', 'middle'), text(mid, Y(0.055) + 20, wide ? '$40 million of profit on $200 million of assets' : '$40 million on $200 million', '', 'middle'));
      if (step) svg.append(text(pm, Y(0.055), 'Project: 14%'.slice(wide ? 0 : 9), 'cf-strong', 'middle'), text(pm, Y(0.055) + 20, wide ? '$7 million' : '$7', '', 'middle'));
      if (step && wide) svg.append(text(pm, Y(0.055) + 39, 'on $50 million', '', 'middle'));
      if (step && !wide) svg.append(text(pm, Y(0.055) - 20, 'Project', 'cf-tick', 'middle'));
      if (riKnown) {
        svg.append(s('text', { x: mid, y: Y(0.145) + 4, 'text-anchor': 'middle', class: 'cf-num', style: white }, '$20 million'));
        if (step) svg.append(s('text', { x: pm, y: Y(0.12) + 6, 'text-anchor': 'middle', class: 'cf-num', style: white }, wide ? '+$2 million' : '+$2'));
      }
      svg.append(text(L + 8, Y(rate) + 19, '10% charge', 'cf-tick'));
      if (step >= 2) svg.append(line(L, Y(now.roi), X(250), Y(now.roi), 'var(--cf-paper)', 7), line(L, Y(now.roi), X(250), Y(now.roi), 'var(--cf-ink)', 3), text(X(250), Y(0.20) - 9, 'Average: 18.8%', 'cf-strong cf-halo', 'end'));
      const ends = step ? [[200, '$200'], [250, '$250']] : [[200, '$200']];
      svg.append(text(L, B + 20, '$0', 'cf-tick'));
      ends.forEach(([v, t]) => svg.append(line(X(v), B, X(v), B + 6, 'var(--cf-ink-3)', 1), text(X(v), B + 20, t, 'cf-tick', 'middle')));
      svg.append(text(R, B + 42, 'Average operating assets, $ millions', 'cf-tick', 'end'));
      const items = [['cf-area cf-soft', '', 'Operating profit']];
      if (riKnown) items.push(['cf-area', 'var(--cf-income)', 'Residual income']);
      if (step >= 2) items.push(['cf-rule', 'var(--cf-ink)', 'ROI, the average height']);
      plot.replaceChildren(legend(items.concat([['cf-rule cf-broken', 'var(--cf-ink)', 'Capital charge']])), svg);

      say.textContent = [
        'The division earns $40 million on $200 million of assets, so ROI is 20%. The 10% capital charge is $20 million, which leaves $20 million of residual income.',
        'The project earns $7 million on $50 million of assets, or 14%. Together, profit is $47 million on $250 million of assets. Predict both measures before you go on.',
        'ROI is the average height of the whole shape: $47 million ÷ $250 million = 18.8%. It was 20% before the project.',
        'RI is the area above the 10% line. The capital charge is now $25 million, so RI is $47 million − $25 million = $22 million. It was $20 million before the project.'][step];
      const cells = (f, known) => [f(was)].concat(step ? [known ? f(now) : '?'] : []);
      data.set(table(['$ millions', 'Division'].concat(step ? ['With the project'] : []), [
        ['Operating profit'].concat(cells((v) => usd(v.profit), true)), ['Average operating assets'].concat(cells((v) => usd(v.assets), true)), ['Capital charge at 10%'].concat(cells((v) => usd(v.charge), step !== 1 && step !== 2)),
        ['ROI'].concat(cells((v) => pct(v.roi), step >= 2)), ['Residual income'].concat(cells((v) => usd(v.ri), step === 3))]));
    };
    return draw;
  };

  // ---------- price and usage variances as areas ----------
  // Three prices and three quantities. The steps skip the amounts used in other course materials.
  FIGURES.variance = (root) => {
    const PRICES = [4.7, 5, 5.3], POUNDS = [5700, 6000, 6300];
    let price = 5.3, pounds = 6300, W = 0;
    const plot = h('div', { class: 'cf-plot' }), say = h('p', { class: 'cf-say', 'aria-live': 'polite' }), data = dataBox(), lb = (v) => v.toLocaleString('en-US');
    root.append(
      h('p', { class: 'cf-prompt' }, 'Set the price to $5.00 and predict which strip will disappear. Then choose $4.70 with 6,300 pounds. Before you look, predict whether the total will be favorable.'),
      h('div', { class: 'cf-controls cf-two' }, [choices('Price paid per pound', PRICES.map((v) => usd(v, 2)), 2, (i) => { price = PRICES[i]; draw(W); }), choices('Pounds bought and used', POUNDS.map(lb), 2, (i) => { pounds = POUNDS[i]; draw(W); })]), plot, say, data.node);

    const draw = (width) => {
      W = width; if (!W) return;
      const m = variance(price, pounds), wide = W >= 560, L = wide ? 124 : 54, R = W - 2, T = 40, H = wide ? 400 : 424, B = H - (wide ? 84 : 106), X = (v) => L + v / 6350 * (R - L), Y = (v) => B - v / 5.4 * (B - T);
      const mark = (v) => v ? `${usd(Math.abs(v))} ${v > 0 ? 'U' : 'F'}` : '$0', full = (v) => v ? `${usd(Math.abs(v))} ${v > 0 ? 'unfavorable' : 'favorable'}` : '$0';
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Allowed cost is 6,000 pounds at $5.00, or $30,000. Actual cost is ${lb(pounds)} pounds at ${usd(price, 2)}, or ${usd(m.actual)}. Price variance: ${full(m.price)}. Usage variance: ${full(m.usage)}. Total: ${full(m.total)}.` });
      const rect = (a, b, c, d, extra) => s('rect', Object.assign({ x: X(a), y: Y(d), width: X(b) - X(a), height: Y(c) - Y(d) }, extra)), saved = { fill: 'var(--cf-paper)', stroke: 'var(--cf-ink-3)', 'stroke-width': 1.5, 'stroke-dasharray': '5 4' };
      svg.append(rect(0, 6000, 0, 5, { fill: 'var(--cf-grid)' }));
      // a cost above the standard is a filled strip, and a saving is an empty one cut out of the allowed cost
      if (m.usage) svg.append(m.usage > 0 ? rect(6000, pounds, 0, 5, { fill: 'var(--cf-ink-3)' }) : rect(pounds, 6000, 0, 5, saved));
      if (m.price) svg.append(m.price > 0 ? rect(0, pounds, 5, price, { fill: 'var(--cf-ask)' }) : rect(0, pounds, price, 5, saved));
      svg.append(rect(0, pounds, 0, price, { fill: 'none', stroke: 'var(--cf-ink)', 'stroke-width': 2.5 }));
      const same = price === 5, hi = Math.max(price, 5), lo = Math.min(price, 5), tag = (v) => (wide ? (v === 5 ? (same ? 'Both ' : 'Standard ') : 'Actual ') : '') + usd(v, 2);
      svg.append(text(L - 8, Y(hi) + (same ? 5 : 3), tag(hi), 'cf-tick', 'end')); if (!same) svg.append(text(L - 8, Y(lo) + 13, tag(lo), 'cf-tick', 'end'));
      svg.append(text(L - 8, B + 4, '$0', 'cf-tick', 'end'));
      const foot = (v, row, t) => svg.append(line(X(v), B, X(v), B + 10 + row * 19, 'var(--cf-ink-3)', 1), text(X(v) - 5, B + 18 + row * 19, t, 'cf-tick', 'end'));
      if (pounds === 6000) foot(6000, 0, '6,000 pounds allowed and used'); else { foot(Math.min(pounds, 6000), 0, pounds > 6000 ? '6,000 allowed' : `${lb(pounds)} used`); foot(Math.max(pounds, 6000), 1, pounds > 6000 ? `${lb(pounds)} pounds used` : '6,000 pounds allowed'); }

      const right = X(Math.min(pounds, 6000)) - 10, left = L + 14, midY = Y(2.5);
      svg.append(text(left, 16, `Price variance: ${mark(m.price)}`, 'cf-strong'), text(wide ? left + 190 : left, wide ? 16 : 33, m.price ? `${usd(Math.abs(price - 5), 2)} × ${lb(pounds)} pounds` : '', wide ? '' : 'cf-tick'));
      svg.append(text(left, midY - 44, 'Allowed cost: $30,000', 'cf-strong'), text(left, midY - 25, '6,000 pounds × $5.00', ''));
      svg.append(text(right, midY + 42, `Usage variance: ${mark(m.usage)}`, 'cf-strong', 'end'), text(right, midY + 61, m.usage ? `${lb(Math.abs(pounds - 6000))} pounds × $5.00` : '', '', 'end'));
      const y = H - (wide ? 8 : 27);
      if (wide) svg.append(text(0, y, `Actual cost ${usd(m.actual)} − allowed cost $30,000 = ${mark(m.total)}`, 'cf-strong'));
      else svg.append(text(0, y, `Actual cost ${usd(m.actual)}`, 'cf-strong'), text(0, y + 19, `− allowed cost $30,000 = ${mark(m.total)}`, 'cf-strong'));
      plot.replaceChildren(legend([['cf-area', 'var(--cf-grid)', 'Allowed cost'], ['cf-area', 'var(--cf-ask)', 'Extra cost from the price'], ['cf-area', 'var(--cf-ink-3)', 'Extra cost from usage'], ['cf-dash cf-box', '', 'Saving'], ['cf-area cf-frame', '', 'Actual cost']]), svg);

      const gap = Math.abs(pounds - 6000), first = m.price > 0 ? `The price is $0.30 above the standard on all ${lb(pounds)} pounds, which costs ${usd(m.price)}.` : m.price ? `The price is $0.30 below the standard on all ${lb(pounds)} pounds, which saves ${usd(-m.price)}.` : 'The price matches the standard, so there is no price variance.';
      const second = m.usage > 0 ? ` The extra ${gap} pounds cost ${usd(m.usage)} at the standard price.` : m.usage ? ` Using ${gap} fewer pounds saves ${usd(-m.usage)} at the standard price.` : ' The pounds used match the allowance, so there is no usage variance.';
      const third = m.total ? ` In total, actual cost is ${usd(Math.abs(m.total))} ${m.total > 0 ? 'above' : 'below'} the $30,000 allowed, so the total is ${m.total > 0 ? 'unfavorable (U)' : 'favorable (F)'}.` : ' Actual cost equals the $30,000 allowed.';
      say.textContent = first + second + third;
      data.set(table(['Step', 'Calculation', 'Amount'], [['Allowed cost', '6,000 × $5.00', '$30,000'], ['Price variance', `(${usd(price, 2)} − $5.00) × ${lb(pounds)}`, mark(m.price)], ['Usage variance', `(${lb(pounds)} − 6,000) × $5.00`, mark(m.usage)], ['Actual cost', `${lb(pounds)} × ${usd(price, 2)}`, usd(m.actual)], ['Total variance', 'Price + usage', mark(m.total)]]));
    };
    return draw;
  };

  // ---------- an increase can still disappoint ----------
  FIGURES.surprise = (root) => {
    const plot = h('div', { class: 'cf-plot' });
    root.append(plot);
    return (W) => {
      const wide = W >= 560, L = wide ? 70 : 12, R = W - L, X = (v) => L + (v - EPS.last) / (EPS.forecast - EPS.last) * (R - L), H = 208, y = 74, ends = wide ? ['middle', 'middle'] : ['start', 'end'];
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': ALT.surprise }), was = X(EPS.last), now = X(EPS.actual), want = X(EPS.forecast);
      for (const [x, to] of [[was, 112], [now, 168], [want, 168]]) svg.append(line(x, y, x, to, 'var(--cf-line)', 1.5));
      svg.append(line(was, y, want, y, 'var(--cf-ink-3)', 2));
      [[was, 'Last year', EPS.last, ends[0]], [now, 'Announced', EPS.actual, 'middle'], [want, 'Forecast', EPS.forecast, ends[1]]].forEach(([x, name, v, side], i) => {
        const shift = side === 'start' ? -8 : side === 'end' ? 8 : 0;
        svg.append(text(x + shift, 18, name, '', side), text(x + shift, 43, usd(v, 2), 'cf-num', side));
        svg.append(s('circle', { cx: x, cy: y, r: i === 2 ? 7.5 : 9, fill: i === 2 ? 'var(--cf-paper)' : 'var(--cf-income)', stroke: i === 2 ? 'var(--cf-income)' : 'var(--cf-paper)', 'stroke-width': i === 2 ? 3 : 2 }));
      });
      svg.append(arrow(was, now, 112, 'var(--cf-ink)'), text(wide ? was : 0, 135, 'Change from last year: +$0.25', 'cf-strong cf-halo'));
      svg.append(arrow(want, now, 168, 'var(--cf-ink)'), text(want, 191, 'Compared with the forecast: −$0.12', 'cf-strong cf-halo', 'end'));
      plot.replaceChildren(legend([['', 'var(--cf-income)', 'Reported earnings per share'], ['cf-ring cf-made', '', 'Forecast made before the announcement']]), svg);
    };
  };
  ALT.surprise = 'Three amounts of earnings per share on one line, drawn to scale. Last year was $2.05, the announced amount is $2.30, and the forecast was $2.42. '
    + 'An arrow from last year to the announced amount points up the line: a change of +$0.25. An arrow from the forecast back to the announced amount points down the line: −$0.12.';

  // ---------- build a CAR ----------
  FIGURES.car = (root) => {
    const DAYS = car(), named = (d) => 'Day ' + (d > 0 ? '+' : d < 0 ? '−' : '') + Math.abs(d), pc = (v) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + '%', plus = (v) => (v > 0 ? '+' : '') + pc(v);
    let at = STATIC ? 2 : 0, W = 0;
    const plot = h('div', { class: 'cf-plot' }), say = h('p', { class: 'cf-say', 'aria-live': 'polite' }), data = dataBox();
    root.append(
      h('p', { class: 'cf-prompt' }, 'Cedar’s stock fell 3.1% on day 0, and the market fell 0.8%. Before you choose day 0, predict the abnormal return and the sum so far.'),
      h('div', { class: 'cf-controls' }, steps('Day of the event window', DAYS.map((d) => named(d.day)), at, (i) => { at = i; draw(W); })), plot, say, data.node);

    const draw = (width) => {
      W = width; if (!W) return;
      const L = 46, col = (W - L) / 3, mid = (i) => L + (i + 0.5) * col, u = 40, top = 84, z1 = top + 50, b1 = z1 + 3.55 * u, z2 = b1 + 70, b2 = z2 + 2.9 * u, H = b2 + 28, now = DAYS[at], shown = DAYS.slice(0, at + 1);
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': shown.map((d) => `${named(d.day)}: Cedar returned ${pc(d.stock)} and the market ${pc(d.market)}, so the abnormal return is ${plus(d.ar)}.`).join(' ') + ` The abnormal returns so far add up to ${plus(now.car)}.` });
      svg.append(text(0, 16, `Abnormal return, ${named(now.day).toLowerCase()}`, ''), text(0, 41, plus(now.ar), 'cf-num'), text(W, 16, at === 2 ? 'Three-day CAR' : 'Sum so far', '', 'end'), text(W, 41, plus(now.car), 'cf-num', 'end'));
      svg.append(s('rect', { x: mid(at) - col / 2 + 2, y: top, width: col - 4, height: H - top, rx: 8, fill: 'var(--cf-panel)' }));
      const axis = (zero, low) => { for (let v = 0; v >= low; v--) svg.append(line(L, zero - v * u, W, zero - v * u, v ? 'var(--cf-grid)' : 'var(--cf-ink-3)', v ? 1 : 1.5), text(L - 8, zero - v * u + 5, pc(v).replace('.0', ''), 'cf-tick', 'end')); };
      svg.append(text(0, top - 12, 'Returns each day', 'cf-strong'), text(0, z2 - 42, 'Abnormal returns, added end to end', 'cf-strong'));
      axis(z1, -3); axis(z2, -2);
      let sum = 0;
      DAYS.forEach((d, i) => {
        const x = mid(i), Y = (v) => z1 - v * u, Z = (v) => z2 - v * u, on = i === at ? ' cf-onpanel' : '';
        svg.append(text(x, H - 8, named(d.day), i === at ? 'cf-strong' : 'cf-tick', 'middle'));
        if (i > at) return;
        const bar = (a, w, from, to, fill, zero) => s('rect', { x: a, y: Math.min(zero - from * u, zero - to * u), width: w, height: Math.abs(to - from) * u, fill });
        svg.append(bar(x - 34, 26, 0, d.market, 'var(--cf-ink-3)', z1), bar(x + 8, 26, 0, d.stock, 'var(--cf-value)', z1), bar(x - 4, 8, d.market, d.stock, 'var(--cf-ink)', z1));
        for (const [v, a, side] of [[d.market, x - 8, 'end'], [d.stock, x + 8, 'start']]) svg.append(text(a, Y(v) + (v < 0 ? 17 : -6), pc(v), 'cf-tick cf-halo' + on, side));
        if (i) svg.append(line(mid(i - 1), Z(sum), x, Z(sum), 'var(--cf-ink-3)', 1.5, { 'stroke-dasharray': '4 3' }));
        svg.append(bar(x - 4, 8, sum, d.car, 'var(--cf-ink)', z2), i === 1 ? text(x + 11, Z((sum + d.car) / 2) + 5, plus(d.ar), 'cf-strong cf-halo' + on) : text(x, i ? Z(d.car) + 18 : Z(d.car) - 7, plus(d.ar), 'cf-strong cf-halo' + on, 'middle'));
        sum = d.car;
      });
      plot.replaceChildren(legend([['cf-area', 'var(--cf-ink-3)', 'Market return'], ['cf-area', 'var(--cf-value)', 'Cedar’s stock return'], ['cf-bar', 'var(--cf-ink)', 'Abnormal return']]), svg);

      const minus = (d) => `${pc(d.stock)} − ${d.market < 0 ? `(${pc(d.market)})` : pc(d.market)} = ${plus(d.ar)}`;
      say.textContent = [`On day −1, the abnormal return is ${minus(DAYS[0])}. It is the first amount in the sum.`,
        `On day 0, the abnormal return is ${minus(DAYS[1])}. Part of Cedar’s 3.1% drop was a drop in the whole market. The sum so far is 0.2% − 2.3% = −2.1%.`,
        `On day +1, the abnormal return is ${minus(DAYS[2])}. The three-day CAR is 0.2% − 2.3% − 0.2% = −2.3%. Days −1 and +1 cancel, so the CAR equals the day 0 abnormal return.`][at];
      data.set(table(['Day', 'Cedar return', 'Market return', 'Abnormal return', 'Sum so far'], shown.map((d) => [named(d.day), pc(d.stock), pc(d.market), plus(d.ar), plus(d.car)])));
    };
    return draw;
  };

  // ---------- income to operating cash ----------
  FIGURES.cfo = (root) => {
    const ROWS = [
      ['Depreciation of $6,000', 'Depreciation is an expense with no cash payment this year, so add it back.'],
      ['Receivables rise by $4,000', 'Revenue is $4,000 more than collections, so subtract the difference.'],
      ['Supplies inventory falls by $3,000', 'Lantern used $3,000 more supplies than it bought. That difference was paid for earlier, so add it back.'],
      ['Payables fall by $1,000', 'Lantern paid suppliers $1,000 more than this year’s purchases, so subtract the difference.'],
      ['Contract liabilities rise by $7,000', 'Customers’ cash came in $7,000 ahead of the tutoring revenue, so add it.'],
    ];
    const m = cashBridge(), short = ['Net income', 'Depreciation', 'Receivables', 'Supplies inventory', 'Payables', 'Contract liabilities'];
    let at = STATIC ? 5 : 0, W = 0;
    const plot = h('div', { class: 'cf-plot' }), say = h('p', { class: 'cf-say', 'aria-live': 'polite' }), data = dataBox();
    const move = slider({ label: 'Step', min: 0, max: 5, step: 1, value: at, format: (v) => short[v], change: (v) => { at = v; draw(W); } });
    const amount = (v) => (v > 0 ? '+' : '') + usd(v);
    root.append(
      h('p', { class: 'cf-prompt' }, 'Before each step, predict whether the change will be added to income or subtracted from it.'),
      h('div', { class: 'cf-controls' }, move.node), plot, say, data.node);

    const draw = (width) => {
      W = width; if (!W) return;
      const wide = W >= 560, L = wide ? 262 : 16, R = W - (wide ? 84 : 6), X = (v) => L + (v - 49800) / 12000 * (R - L), row = wide ? 40 : 54, T = 24, drop = wide ? 0 : 23, H = T + 7 * row + (wide ? 0 : 4), mid = (i) => T + i * row + 18, total = at ? m[at - 1].to : 50000, done = at === 5;
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Net income is $50,000. ' + m.slice(0, at).map((r, i) => `${ROWS[i][0]}: ${amount(r.change)}, which gives ${usd(r.to)}.`).join(' ') + (done ? ' Operating cash flow is $61,000.' : ` The adjustments still to come: ${ROWS.slice(at).map((r) => r[0]).join(', ')}.`) });
      svg.append(text(W, 14, 'Running total', 'cf-tick', 'end'));
      if (at) svg.append(s('rect', { x: 0, y: T + at * row - (wide ? 2 : 0), width: W, height: row - 2, rx: 6, fill: 'var(--cf-panel)' }));
      for (let i = 0; i <= at; i++) { const x = X(i ? m[i - 1].to : 50000); if (i < at || at === 5) for (const [a, b] of wide ? [[mid(i), mid(i + 1)]] : [[mid(i) + drop, mid(i + 1) - 11], [mid(i + 1) + 10, mid(i + 1) + drop]]) svg.append(line(x, a, x, b, 'var(--cf-line)', 1.5)); }
      const on = (i) => ' cf-halo' + (at && i === at ? ' cf-onpanel' : '');
      const label = (i, name, right, strong) => svg.append(text(wide ? 8 : 6, mid(i) + 5, name, (strong ? 'cf-strong' : '') + on(i)), text(W - 6, mid(i) + 5, right, (strong ? 'cf-strong' : '') + on(i), 'end'));
      const dot = (i, v, fill) => svg.append(s('circle', { cx: X(v), cy: mid(i) + drop, r: 8, fill, stroke: 'var(--cf-paper)', 'stroke-width': 2 }));
      label(0, 'Net income', '$50,000', true); dot(0, 50000, 'var(--cf-income)');
      ROWS.forEach(([name], i) => {
        const r = m[i], y = mid(i + 1) + drop, known = i < at, now = i + 1 === at;
        label(i + 1, name, known ? usd(r.to) : '?', now);
        if (!known) return;
        const a = X(Math.min(r.from, r.to)), b = X(Math.max(r.from, r.to)), after = b + 70 < R + (wide ? 10 : 0);
        svg.append(arrow(X(r.from), X(r.to), y, now ? 'var(--cf-ink)' : 'var(--cf-ink-3)'), text(after ? b + 10 : a - 10, y + 5, amount(r.change), (now ? 'cf-strong' : '') + on(i + 1), after ? 'start' : 'end'));
      });
      label(6, wide ? 'Operating cash flow (CFO)' : 'Operating cash flow (CFO)', done ? '$61,000' : '?', true); if (done) dot(6, 61000, 'var(--cf-cash)');
      plot.replaceChildren(legend([['', 'var(--cf-income)', 'Net income'], ['cf-bar cf-flat', 'var(--cf-ink-3)', 'Adjustment'], ['', 'var(--cf-cash)', 'Operating cash flow']]), svg);

      say.textContent = at ? `${ROWS[at - 1][1]} ${usd(m[at - 1].from)} ${m[at - 1].change > 0 ? '+' : '−'} ${usd(Math.abs(m[at - 1].change))} = ${usd(total)}.` + (done ? ' That is CFO. Net accruals are $50,000 − $61,000 = −$11,000.' : '')
        : 'Lantern reports net income of $50,000. Five changes separate that amount from operating cash flow. Move to the first one.';
      data.set(table(['Step', 'Adjustment', 'Running total'], [['Net income', '', '$50,000']].concat(m.slice(0, at).map((r, i) => [ROWS[i][0], amount(r.change), usd(r.to)]))));
    };
    return draw;
  };

  // ---------- one pool of inventory cost ----------
  // Width is units and height is cost per unit, so area is cost.
  FIGURES.layers = (root) => {
    let step = 0, W = 0;
    const plot = h('div', { class: 'cf-plot' }), say = h('p', { class: 'cf-say', 'aria-live': 'polite' }), data = dataBox(), fifo = inventory('fifo'), avg = inventory('average');
    root.append(
      h('p', { class: 'cf-prompt' }, 'Ten of the 15 units are sold. Before you choose a method, predict which one gives the higher cost of goods sold (COGS). Then predict what happens to the $168 total.'),
      h('div', { class: 'cf-controls' }, steps('How to split the cost', ['1. Cost available', '2. FIFO', '3. Weighted average'], step, (i) => { step = i; draw(W); })), plot, say, data.node);

    const picture = (at, w, title) => {
      const m = at === 2 ? avg : fifo, k = 12, X = (n) => n / 15 * w, T = 54, tall = 150, B = T + tall, Y = (c) => B - c / k * tall, g = s('g', {}), H = B + (at ? 52 : 30), cut = X(10);
      const block = (a, b, cost, fill, extra) => s('rect', Object.assign({ x: X(a) + 1, y: Y(cost), width: X(b - a) - 2, height: B - Y(cost), fill }, extra));
      const inside = (a, b, cost, one, two, onto) => [one, two].forEach((t, i) => g.append(s('text', { x: X((a + b) / 2), y: Y(cost / 2) + 2 + i * 19, 'text-anchor': 'middle', style: onto ? 'fill:var(--cf-paper);font-weight:700' : 'font-weight:' + (i ? 400 : 700) }, t)));
      if (title) g.append(text(0, 16, title, 'cf-num'));
      if (!at) {
        g.append(block(0, 6, 10, 'var(--cf-grid)'), block(6, 15, 12, 'var(--cf-grid)'));
        inside(0, 6, 10, '6 units at $10', '$60'); inside(6, 15, 12, '9 units at $12', '$108');
        g.append(text(0, 40, 'Oldest cost', 'cf-tick'), text(w, 40, 'Newest cost', 'cf-tick', 'end'), text(0, B + 23, 'Cost available: $60 + $108 = $168', 'cf-strong'));
      } else {
        g.append(text(cut / 2, 42, 'Sold: 10 units', '', 'middle'), text((cut + w) / 2, 42, 'Left: 5 units', '', 'middle'));
        if (at === 1) {
          g.append(block(0, 6, 10, 'var(--cf-income)'), block(6, 10, 12, 'var(--cf-income)'), block(10, 15, 12, 'var(--cf-ink-3)'));
          inside(0, 6, 10, '6 × $10', '= $60', true); inside(6, 10, 12, '4 × $12', '= $48', true); inside(10, 15, 12, '5 × $12', '= $60', true);
        } else {
          g.append(block(0, 10, m.unit, 'var(--cf-income)'), block(10, 15, m.unit, 'var(--cf-ink-3)'));
          g.append(s('path', { d: `M0 ${Y(10)}H${X(6)}V${Y(12)}H${w}`, fill: 'none', stroke: 'var(--cf-paper)', 'stroke-width': 4 }), s('path', { d: `M0 ${Y(10)}H${X(6)}V${Y(12)}H${w}`, fill: 'none', stroke: 'var(--cf-ink)', 'stroke-width': 1.75, 'stroke-dasharray': '5 4' }));
          inside(0, 10, m.unit, '10 × $11.20', '= $112', true); inside(10, 15, m.unit, '5 × $11.20', '= $56', true);
        }
        g.append(text(0, B + 23, 'COGS: ' + usd(m.cogs), 'cf-strong'), text(w, B + 23, 'Ending inventory: ' + usd(m.left), 'cf-strong', 'end'), text(0, B + 44, `${usd(m.cogs)} + ${usd(m.left)} = $168`, ''));
      }
      const label = at === 0 ? 'Fifteen units are available: 6 at $10 and 9 at $12, for $168 in all.'
        : at === 1 ? 'FIFO: the 10 units sold carry the oldest costs, 6 at $10 and 4 at $12, so COGS is $108. The 5 units left are at $12, so ending inventory is $60. The two add up to $168.'
          : 'Weighted average: every unit costs $168 divided by 15, or $11.20. COGS for 10 units is $112 and ending inventory for 5 units is $56. The two add up to $168.';
      return { g, H, label };
    };
    const key = (at) => legend(at ? [['cf-area', 'var(--cf-income)', 'Cost of goods sold (COGS)'], ['cf-area', 'var(--cf-ink-3)', 'Ending inventory']].concat(at === 2 ? [['cf-rule cf-broken', 'var(--cf-ink)', 'What each unit cost']] : []) : [['cf-area', 'var(--cf-grid)', 'Cost not yet split']]);
    const draw = (width) => {
      W = width; if (!W) return;
      if (STATIC) { // the still image shows both methods side by side
        const gap = 30, w = (W - gap) / 2, l = picture(1, w, 'FIFO'), r = picture(2, w, 'Weighted average');
        plot.replaceChildren(key(2), s('svg', { viewBox: `0 0 ${W} ${l.H}`, role: 'img', 'aria-label': l.label + ' ' + r.label }, [l.g, put(r.g, { transform: `translate(${w + gap} 0)` })]));
        return;
      }
      const p = picture(step, W);
      plot.replaceChildren(key(step), s('svg', { viewBox: `0 0 ${W} ${p.H}`, role: 'img', 'aria-label': p.label }, p.g));
      say.textContent = ['Width is units and height is the cost of each unit, so the whole area is $168. A method splits it between the 10 units sold and the 5 units left.',
        'FIFO assigns the oldest costs to the units sold. COGS is $60 + $48 = $108, and the 5 units left carry the newest cost, $12 each. FIFO does not say which units the customers took home.',
        'Every unit gets the average cost, $168 ÷ 15 = $11.20. COGS is $112, which is $4 more than under FIFO. Ending inventory is $4 less, so the two still add up to $168.'][step];
      const row = (name, f) => [name, f(fifo)].concat(step === 2 ? [f(avg)] : []);
      data.set(step ? table(['', 'FIFO'].concat(step === 2 ? ['Weighted average'] : []), [row('Cost of goods sold, 10 units', (v) => usd(v.cogs)), row('Ending inventory, 5 units', (v) => usd(v.left)), row('Cost available, 15 units', (v) => usd(v.cost))])
        : table(['Layer', 'Units', 'Cost per unit', 'Cost'], [['Beginning inventory', '6', '$10', '$60'], ['Purchases', '9', '$12', '$108'], ['Available', '15', '', '$168']]));
    };
    return draw;
  };

  // ---------- a longer useful life ----------
  FIGURES.life = (root) => {
    const LIVES = [5, 8, 10], base = press(5);
    let years = STATIC ? 8 : 5, W = 0;
    const plot = h('div', { class: 'cf-plot' }), say = h('p', { class: 'cf-say', 'aria-live': 'polite' }), data = dataBox();
    root.append(
      h('p', { class: 'cf-prompt' }, 'Before you choose 8 years, predict what happens to the expense in Year 1 and in Year 7. Then predict what happens to the total.'),
      h('div', { class: 'cf-controls' }, choices('Useful life at purchase', LIVES.map((v) => v + ' years'), 0, (i) => { years = LIVES[i]; draw(W); })), plot, say, data.node);

    const draw = (width) => {
      W = width; if (!W) return;
      const m = press(years), longer = years > 5, less = base.annual - m.annual, L = 58, R = W, T = 112, H = 356, B = H - 48, cell = (R - L) / 10, X = (n) => L + n * cell, Y = (v) => B - v / 4000 * (B - T);
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Straight-line depreciation of the press over ${years} years: ${usd(m.annual)} in each of Years 1 through ${years}, or $20,000 in all.` + (longer ? ` With a 5-year life it is $4,000 in each of Years 1 through 5. The longer life takes ${usd(less)} off each of those years and puts ${usd(m.annual)} in each of Years 6 through ${years}.` : '') });
      svg.append(text(0, 16, 'Expense each year', ''), text(0, 41, usd(m.annual), 'cf-num'), text(W / 2, 16, `Total, Years 1–${years}`, ''), text(W / 2, 41, '$20,000', 'cf-num'));
      [0, 1000, 2000, 3000, 4000].forEach((v) => svg.append(line(L, Y(v), R, Y(v), v ? 'var(--cf-grid)' : 'var(--cf-line)', 1), text(L - 10, Y(v) + 5, usd(v), 'cf-tick', 'end')));
      for (let i = 0; i < 10; i++) {
        if (i < years) svg.append(s('rect', { x: X(i) + 2, y: Y(m.annual), width: cell - 4, height: B - Y(m.annual), fill: 'var(--cf-income)' }));
        if (longer && i < 5) svg.append(s('rect', { x: X(i) + 2.75, y: Y(4000) + 0.75, width: cell - 5.5, height: Y(m.annual) - Y(4000) - 2, fill: 'none', stroke: 'var(--cf-ink-3)', 'stroke-width': 1.5, 'stroke-dasharray': '5 4' }));
        svg.append(text(X(i + 0.5), B + 20, String(i + 1), 'cf-tick', 'middle'));
      }
      svg.append(text(R, B + 42, 'Year of use', 'cf-tick', 'end'));
      const tag = (a, b, v, one, two) => svg.append(text(X((a + b) / 2), Y(v) - 27, one, 'cf-halo', 'middle'), text(X((a + b) / 2), Y(v) - 8, two, 'cf-strong cf-halo', 'middle'));
      if (longer) { tag(0, 5, 4000, 'Years 1–5', `${usd(less)} less`); tag(5, W < 560 ? 5 + 2 * 48 / cell : years, m.annual, `Years 6–${years}`, `${usd(m.annual)} more`); }
      plot.replaceChildren(legend([['cf-area', 'var(--cf-income)', 'Depreciation expense']].concat(longer ? [['cf-dash cf-box', '', 'Expense a 5-year life would add']] : [])), svg);

      say.textContent = longer ? `$20,000 ÷ ${years} years = ${usd(m.annual)} a year. Each of Years 1–5 carries ${usd(less)} less expense than under a 5-year life, or ${usd(5 * less)} in all. Years 6–${years} carry that same ${usd(5 * less)}, so the total does not change.`
        : 'The press costs $24,000 and has a $4,000 residual value, so $20,000 is spread over its life. With 5 years, each year carries $4,000 of expense.';
      const list = Array.from({ length: 10 }, (_, i) => i + 1), spent = (p, t) => usd(t <= p.years ? p.annual : 0);
      data.set(table(['Year', 'Expense, 5-year life'].concat(longer ? [`Expense, ${years}-year life`] : []),
        list.map((t) => [String(t), spent(base, t)].concat(longer ? [spent(m, t)] : [])).concat([['Total', '$20,000'].concat(longer ? ['$20,000'] : [])])));
    };
    return draw;
  };

  // ---------- research cohorts ----------
  FIGURES.cohorts = (root) => {
    const LIFE = [0, 3, 5];
    let step = 0, W = 0;
    const plot = h('div', { class: 'cf-plot' }), say = h('p', { class: 'cf-say', 'aria-live': 'polite' }), data = dataBox();
    root.append(
      h('p', { class: 'cf-prompt' }, 'Before you choose a 3-year life, predict which year’s spending has the largest share left at the end of Year 3. Then predict whether a 5-year life makes Year 3 income higher or lower.'),
      h('div', { class: 'cf-controls' }, steps('Treatment of the spending', ['Expense at once', '3-year life', '5-year life'], step, (i) => { step = i; draw(W); })), plot, say, data.node);

    const picture = (n, w, title) => {
      const m = cohorts(n), X = (v) => v / 150 * w, bar = 28, row = 82, T = title ? 30 : 0, g = s('g', {});
      if (title) g.append(text(0, 16, title, 'cf-num'));
      m.list.forEach((c, i) => {
        const y = T + i * row; let x = 0;
        g.append(text(0, y + 16, `Year ${i + 1} spending: ${usd(c.cost)}`, 'cf-strong'));
        [[c.left, { fill: 'var(--cf-ink-3)' }], [c.now, { fill: 'var(--cf-income)' }], [c.before, { fill: 'none', stroke: 'var(--cf-ink-3)', 'stroke-width': 1.5, 'stroke-dasharray': '5 4' }]].forEach(([v, look]) => {
          if (!v) return;
          const pad = look.stroke ? 0.75 : 0;
          g.append(s('rect', Object.assign({ x: X(x) + (x ? 1.5 : 0) + pad, y: y + 25 + pad, width: X(v) - (x ? 1.5 : 0) - 2 * pad, height: bar - 2 * pad }, look)), text(X(x + v / 2), y + 70, usd(v), '', 'middle'));
          x += v;
        });
      });
      const y = T + 3 * row + 8, H = y + 72;
      g.append(line(0, y, w, y, 'var(--cf-line)', 1));
      [['Asset at the end of Year 3', usd(m.left)], ['Year 3 expense', usd(m.now)], [w >= 400 ? 'Year 3 income, compared with expensing at once' : 'Year 3 income vs. expensing', m.gain ? '+' + usd(m.gain) : 'no change']].forEach(([a, b], i) => g.append(text(0, y + 22 + i * 22, a, ''), text(w, y + 22 + i * 22, b, 'cf-strong', 'end')));
      const label = (n ? `${n}-year life. ` : 'Expense at once. ') + m.list.map((c, i) => `Of the ${usd(c.cost)} spent in Year ${i + 1}, ${usd(c.left)} is left at the end of Year 3, ${usd(c.now)} is expensed in Year 3, and ${usd(c.before)} was expensed earlier.`).join(' ') + ` The asset is ${usd(m.left)} and Year 3 expense is ${usd(m.now)}.`;
      return { g, H, label };
    };
    const key = () => legend([['cf-area', 'var(--cf-ink-3)', 'Cost not yet amortized'], ['cf-area', 'var(--cf-income)', 'Expensed in Year 3'], ['cf-dash cf-box', '', 'Expensed before Year 3']]);
    const draw = (width) => {
      W = width; if (!W) return;
      if (STATIC) { // the still image shows both lives side by side
        const gap = 30, w = (W - gap) / 2, l = picture(3, w, '3-year life'), r = picture(5, w, '5-year life');
        plot.replaceChildren(key(), s('svg', { viewBox: `0 0 ${W} ${l.H}`, role: 'img', 'aria-label': l.label + ' ' + r.label }, [l.g, put(r.g, { transform: `translate(${w + gap} 0)` })]));
        return;
      }
      const p = picture(LIFE[step], W), all = LIFE.map(cohorts), list = [0].concat(step ? [step] : []);
      plot.replaceChildren(key(), s('svg', { viewBox: `0 0 ${W} ${p.H}`, role: 'img', 'aria-label': p.label }, p.g));
      say.textContent = ['The startup’s accounts expense all of the spending as it happens. No asset is left at the end of Year 3, and Year 3 expense is the full $150.',
        'With a 3-year life, $30 + $80 + $150 = $260 is left at the end of Year 3. Year 3 expense is $30 + $40 = $70 instead of $150, so modeled income is $80 higher.',
        'With a 5-year life, $54 + $96 + $150 = $300 is left at the end of Year 3. Year 3 expense is $18 + $24 = $42 instead of $150, so modeled income is $108 higher. The spending is the same as before.'][step];
      const show = step === 2 ? [0, 1, 2] : list, row = (name, f) => [name].concat(show.map((i) => f(all[i])));
      data.set(table(['End of Year 3', 'Expense at once', '3-year life', '5-year life'].filter((_, i) => !i || show.includes(i - 1)), [
        row('Left from Year 1 spending', (v) => usd(v.list[0].left)), row('Left from Year 2 spending', (v) => usd(v.list[1].left)), row('Left from Year 3 spending', (v) => usd(v.list[2].left)), row('Asset', (v) => usd(v.left)), row('Year 3 expense', (v) => usd(v.now)), row('Year 3 income above expensing at once', (v) => usd(v.gain))]));
    };
    return draw;
  };

  // ---------- counts near zero ----------
  FIGURES.bins = (root) => {
    let step = 0, W = 0;
    const plot = h('div', { class: 'cf-plot' }), say = h('p', { class: 'cf-say', 'aria-live': 'polite' }), data = dataBox(), NAMES = [['−.02 to −.01', '−.01 to 0', '0 to .01', '.01 to .02'], ['−.02 to 0', '0 to .02']];
    root.append(
      h('p', { class: 'cf-prompt' }, 'Compare these bars with your sketch. Before you choose two intervals, predict how tall the new bars will be and what they will hide.'),
      h('div', { class: 'cf-controls' }, steps('Width of the intervals', ['Four intervals', 'Two wider intervals'], step, (i) => { step = i; draw(W); })), plot, say, data.node);

    const picture = (merged, w, title) => {
      const n = bins(merged), L = 32, T = title ? 72 : 42, H = T + 236, B = H - 46, X = (v) => L + (v + 0.02) / 0.04 * (w - L), Y = (v) => B - v / 40 * (B - T), wide = 0.04 / n.length, dec = (v) => (v < 0 ? '−' : '') + (v ? Math.abs(v).toFixed(2).slice(1) : '0'), g = s('g', {});
      if (title) g.append(text(0, 16, title, 'cf-num'));
      [0, 10, 20, 30, 40].forEach((v) => g.append(line(L, Y(v), w, Y(v), v ? 'var(--cf-grid)' : 'var(--cf-line)', 1), text(L - 8, Y(v) + 5, String(v), 'cf-tick', 'end')));
      n.forEach((v, i) => {
        const a = -0.02 + i * wide, next = !merged && (i === 1 || i === 2);
        g.append(s('rect', { x: X(a) + 1.5, y: Y(v), width: X(a + wide) - X(a) - 3, height: B - Y(v), fill: next ? 'var(--cf-ink)' : 'var(--cf-ink-3)' }), text(X(a + wide / 2), Y(v) - 8, String(v), 'cf-num cf-halo', 'middle'));
      });
      for (let i = 0; i <= n.length; i++) { const v = Math.round((-0.02 + i * wide) * 100) / 100; g.append(line(X(v), B, X(v), B + 6, 'var(--cf-ink-3)', 1), text(X(v), B + 22, dec(v), v ? 'cf-tick' : 'cf-strong', i === n.length ? 'end' : i ? 'middle' : 'start')); }
      g.append(line(X(0), T - 34, X(0), B + 6, 'var(--cf-ink)', 1.5, { 'stroke-dasharray': '5 4' }), text(X(0) - 8, T - 24, 'Below zero', '', 'end'), text(X(0) + 8, T - 24, 'Zero or more', ''), text(w, B + 42, 'Earnings divided by assets', 'cf-tick', 'end'));
      const label = merged ? 'Two intervals of earnings divided by assets: 23 observations below zero, and 38 at zero or above.' : 'Four intervals of earnings divided by assets: 15 observations from −.02 to −.01, 8 just below zero, 21 from zero to .01, and 17 from .01 to .02.';
      return { g, H, label };
    };
    const key = (merged) => legend(merged ? [['cf-area', 'var(--cf-ink-3)', 'Observations in the interval']] : [['cf-area', 'var(--cf-ink)', 'The two intervals next to zero'], ['cf-area', 'var(--cf-ink-3)', 'Other intervals']]);
    const draw = (width) => {
      W = width; if (!W) return;
      if (STATIC) { // the still image shows both widths side by side
        const gap = 30, w = (W - gap) / 2, l = picture(false, w, 'Four intervals'), r = picture(true, w, 'Two wider intervals');
        plot.replaceChildren(key(false), s('svg', { viewBox: `0 0 ${W} ${l.H}`, role: 'img', 'aria-label': l.label + ' ' + r.label }, [l.g, put(r.g, { transform: `translate(${w + gap} 0)` })]));
        return;
      }
      const p = picture(step === 1, W);
      plot.replaceChildren(key(step === 1), s('svg', { viewBox: `0 0 ${W} ${p.H}`, role: 'img', 'aria-label': p.label }, p.g));
      say.textContent = step ? 'The two loss intervals become 15 + 8 = 23, and the other two become 21 + 17 = 38. The dip to 8 just below zero no longer shows, although no observation has changed.'
        : 'Just below zero there are 8 observations. Just above zero there are 21. These counts are invented, so they show how a graph works and not what firms do.';
      data.set(table(['Earnings divided by assets', 'Count'], NAMES[step].map((t, i) => [t, String(bins(step === 1)[i])])));
    };
    return draw;
  };

  // ---------- weighted-average shares ----------
  FIGURES.shares = (root) => {
    const plot = h('div', { class: 'cf-plot' });
    root.append(plot);
    return (W) => {
      const m = weighted(), L = 72, R = W, T = 14, H = 372, B = H - 30, X = (v) => L + v / 12 * (R - L), Y = (v) => B - v / 1040000 * (B - T), avg = Y(m.average), base = Y(m.start), n = (v) => v.toLocaleString('en-US'), white = 'fill:var(--cf-paper);font-weight:700';
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': ALT.shares });
      [0, 200000, 400000, 600000, 800000].forEach((v) => svg.append(line(L, Y(v), R, Y(v), v ? 'var(--cf-grid)' : 'var(--cf-line)', 1), text(L - 10, Y(v) + 5, n(v), 'cf-tick', 'end')));
      svg.append(s('rect', { x: L, y: base, width: R - L, height: B - base, fill: 'var(--cf-grid)' }), s('rect', { x: X(6), y: T, width: R - X(6), height: base - T - 2, fill: 'var(--cf-ink-3)' }));
      svg.append(s('rect', { x: L + 0.75, y: avg + 2, width: X(6) - L - 2.25, height: base - avg - 4, fill: 'var(--cf-paper)', stroke: 'var(--cf-ink-3)', 'stroke-width': 1.5, 'stroke-dasharray': '5 4' }));
      svg.append(line(L, avg, R, avg, 'var(--cf-paper)', 6), line(L, avg, R, avg, 'var(--cf-ink)', 3));
      svg.append(text(L, avg - 32, 'Weighted average', 'cf-halo'), text(L, avg - 10, n(m.average), 'cf-num cf-halo'));
      const mid = X(9);
      svg.append(s('text', { x: mid, y: (T + avg) / 2 + 4, 'text-anchor': 'middle', style: white }, '240,000 more'), s('text', { x: mid, y: (avg + base) / 2 + 6, 'text-anchor': 'middle', style: white }, 'for 6 months'));
      svg.append(text(X(6), (base + B) / 2 - 4, '800,000 shares', 'cf-strong', 'middle'), text(X(6), (base + B) / 2 + 16, 'for all 12 months', '', 'middle'));
      [[0, 'January 1', 'start'], [6, 'July 1', 'middle'], [12, 'December 31', 'end']].forEach(([v, t, side]) => svg.append(line(X(v), B, X(v), B + 6, 'var(--cf-ink-3)', 1), text(X(v), B + 24, t, 'cf-tick', side)));
      plot.replaceChildren(legend([['cf-area', 'var(--cf-grid)', 'Outstanding all year'], ['cf-area', 'var(--cf-ink-3)', 'Issued July 1'], ['cf-dash cf-box', '', 'Same area as the part above the average']]), svg);
    };
  };
  ALT.shares = 'Shares outstanding during the year, drawn as areas. A block of 800,000 shares runs for all 12 months. A second block of 240,000 shares sits on top of it from July 1 through December 31, or 6 months. '
    + 'A line at 920,000 marks the weighted average. It cuts the second block in half, and the part above the line has the same area as the gap below the line from January through June.';

  // ---------- NPV and the discount rate ----------
  FIGURES.npv = (root) => {
    const MOST = 25;
    let rate = 10, W = 0, geo = null;
    const plot = h('div', { class: 'cf-plot' }), say = h('p', { class: 'cf-say', 'aria-live': 'polite' }), data = dataBox(), at = (r) => npv(r / 100).npv, full = (v) => usd(Math.round(v * 1000)), base = at(10);
    const pick = slider({ label: 'Discount rate', min: 0, max: MOST, step: 1, value: rate, format: (v) => v + '%', change: (v) => { rate = v; draw(W); } });
    root.append(
      h('p', { class: 'cf-prompt' }, 'The project’s cash flows stay fixed. Before you raise the rate to 15%, predict whether NPV will still be positive. Then make the same prediction for 20%.'),
      h('div', { class: 'cf-controls' }, pick.node), plot, say, data.node);

    const draw = (width) => {
      W = width; if (!W) return;
      const m = npv(rate / 100), good = m.npv > 0, L = 62, R = W - 10, T = 66, H = 372, B = H - 50, lo = -400, hi = 1000, X = (v) => L + v / MOST * (R - L), Y = (v) => B - (v - lo) / (hi - lo) * (B - T), zero = Y(0);
      geo = { L, R };
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', style: 'touch-action:pan-y;cursor:ew-resize', 'aria-label': `Net present value of the project at discount rates from 0% to 25%. The line falls as the rate rises and passes below zero between 17% and 18%. At ${rate}%, NPV is ${full(m.npv)}, so the project ${good ? 'adds value' : 'loses value'}.` });
      svg.append(text(0, 16, `NPV at ${rate}%`, ''), text(0, 41, full(m.npv), 'cf-num'), text(W >= 480 ? 220 : 190, 16, 'Decision at this rate', ''), text(W >= 480 ? 220 : 190, 41, good ? 'Accept' : 'Decline', 'cf-num'));
      svg.append(s('rect', { x: L, y: zero, width: R - L, height: B - zero, fill: 'var(--cf-panel)' }));
      [-400, 0, 400, 800].forEach((v) => svg.append(line(L, Y(v), R, Y(v), v ? 'var(--cf-grid)' : 'var(--cf-ink-3)', v ? 1 : 1.5), text(L - 10, Y(v) + 5, usd(v), 'cf-tick', 'end')));
      svg.append(line(L, B, R, B, 'var(--cf-line)', 1), text(R, B + 42, 'Discount rate', 'cf-tick', 'end'), text(0, B + 42, 'NPV in $ thousands', 'cf-tick'));
      [0, 5, 10, 15, 20, 25].forEach((v) => svg.append(line(X(v), B, X(v), B + 6, 'var(--cf-ink-3)', 1), text(X(v), B + 22, v + '%', 'cf-tick', v === MOST ? 'end' : v ? 'middle' : 'start')));
      svg.append(text(R, T + 6, 'NPV above zero:', '', 'end'), text(R, T + 25, 'the project adds value', '', 'end'), text(L + 10, zero + 28, 'NPV below zero:', ''), text(L + 10, zero + 47, 'the project loses value', ''));
      svg.append(line(X(rate), zero, X(rate), Y(m.npv), 'var(--cf-ink)', 2), s('path', { d: `M${X(rate)} ${B - 1}l-7 -11h14z`, fill: 'var(--cf-ink)' }));
      const pts = []; for (let r = 0; r <= MOST; r += 0.5) pts.push([X(r), Y(at(r))]);
      svg.append(s('path', { d: path(pts), fill: 'none', stroke: 'var(--cf-value)', 'stroke-width': 4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }), s('circle', { cx: X(rate), cy: Y(m.npv), r: 9, fill: 'var(--cf-value)', stroke: 'var(--cf-paper)', 'stroke-width': 2 }));
      plot.replaceChildren(legend([['cf-rule', 'var(--cf-value)', 'NPV of the project'], ['cf-bar', 'var(--cf-ink)', 'NPV at the rate shown']]), svg);

      const gap = m.npv - base;
      say.textContent = `At ${rate}%, NPV is ${full(m.npv)}. ` + (good ? 'It is positive, so the project adds value at this rate. ' : 'It is negative, so the firm should decline the project at this rate. ')
        + (rate === 10 ? 'This is the supplied rate in the worked example.' : `That is ${full(Math.abs(gap))} ${gap < 0 ? 'less' : 'more'} than at 10%, with the same cash flows.`);
      data.set(table(['Year', 'Total cash ($ thousands)', `PV factor at ${rate}%`, 'PV ($ thousands)'], m.rows.map((r, i) => [String(i), usd(r.cash), r.factor.toFixed(6), usd(r.pv, 3)]).concat([['NPV', '', '', usd(m.npv, 3)]])));
    };
    drag(plot, (px) => { const v = geo ? clamp(Math.round((px * W - geo.L) / (geo.R - geo.L) * MOST), 0, MOST) : rate; if (v !== rate) { rate = v; pick.set(v); draw(W); } });
    return draw;
  };

  // ---------- the option to decline ----------
  FIGURES.decline = (root) => {
    const plot = h('div', { class: 'cf-plot' }), m = launch(), val = (v) => (v > 0 ? '+' : '') + usd(v, 3);
    root.append(plot);
    return (W) => {
      const wide = W >= 560, mid = W / 2, dx = wide ? 86 : 42, cols = [W * 0.25, W * 0.75], top1 = 154, top2 = 364, below = 436, H = below + 152;
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': ALT.decline });
      [[0, 142, 'Time 0'], [top1, 198, 'Time 1'], [top2, 60, 'Time 2']].forEach(([y, tall, name]) => svg.append(s('rect', { x: 0, y, width: W, height: tall, rx: 8, fill: 'var(--cf-panel)' }), text(W - 12, y + 24, name, 'cf-tick', 'end')));
      const best = (d) => svg.append(s('path', { d, fill: 'none', stroke: 'var(--cf-ink)', 'stroke-width': 4, 'stroke-linejoin': 'round' }));
      const other = (d, solid) => svg.append(s('path', Object.assign({ d, fill: 'none', stroke: 'var(--cf-ink-3)', 'stroke-width': 1.75 }, solid ? {} : { 'stroke-dasharray': '5 4' })));
      const choose = (x, y, n) => svg.append(s('rect', { x: x - 12, y: y - 12, width: 24, height: 24, rx: 3, fill: 'var(--cf-ink)' }), s('text', { x, y: y + 5, 'text-anchor': 'middle', style: 'fill:var(--cf-paper);font-weight:700' }, n));
      const lines = (x, y, list, side) => list.forEach(([t, cls], i) => svg.append(text(x, y + i * 19, t, cls || '', side || 'middle')));
      // time 0: pay for the research, or stop
      const no = wide ? W * 0.25 : 62, chance = top1 + 36, node = top1 + 92;
      best(`M${mid} 58H${no}V82`); other(`M${mid} 58V${chance}`);
      choose(mid, 58, '1'); lines(mid, 32, [['Pay $4 for research?', 'cf-strong']]);
      lines(no, 100, [['No'], ['worth $0', 'cf-strong']]); lines(mid + 12, 100, [['Yes'], [`worth ${val(m.may)}`, 'cf-strong']], 'start');
      // time 1: demand becomes known, and each state has its own decision
      cols.forEach((x) => other(`M${mid} ${chance}H${x}V${node}`, true));
      svg.append(s('circle', { cx: mid, cy: chance, r: 9, fill: 'var(--cf-paper)', stroke: 'var(--cf-ink)', 'stroke-width': 3 }));
      lines(mid, chance + 29, [['Demand is known']]);
      [['Strong, 0.5', m.strong, '$16', 'end'], ['Weak, 0.5', m.weak, '$4', 'start']].forEach(([name, v, pays, side], i) => {
        const x = cols[i], go = `M${x} ${node}H${x - dx}V${node + 20}`, stop = `M${x} ${node}H${x + dx}V${node + 20}`, yes = v > 0;
        (yes ? other : best)(stop); (yes ? best : other)(go); (yes ? best : other)(`M${x - dx} ${node + 86}V${top2 + 20}`);
        choose(x, node, '2'); lines(x + (i ? 9 : -9), node - 25, [[name]], side);
        lines(x - dx, node + 38, [['Launch'], ['pay $8'], [val(v), 'cf-strong']]); lines(x + dx, node + 38, [['Decline'], ['pay $0'], ['$0', 'cf-strong']]);
        lines(x - dx, top2 + 40, [[wide ? `receive ${pays}` : pays]]);
      });
      // both policies valued at time 0
      const S = (v) => Math.abs(v) / 3.2 * W, y = below + 16;
      svg.append(text(0, y, 'Value at time 0, after paying for the research', 'cf-strong'));
      svg.append(text(0, y + 26, `Must launch in both states: ${val(m.must)}`, ''), s('rect', { x: 0, y: y + 34, width: S(m.must), height: 20, fill: 'var(--cf-value)' }));
      svg.append(text(0, y + 80, `May decline when demand is weak: ${val(m.may)}`, ''), s('rect', { x: 0, y: y + 88, width: S(m.may), height: 20, fill: 'var(--cf-value)' }), s('rect', { x: S(m.may) + 2, y: y + 88.75, width: S(m.must) - S(m.may) - 3, height: 18.5, fill: 'none', stroke: 'var(--cf-ink-3)', 'stroke-width': 1.5, 'stroke-dasharray': '5 4' }));
      svg.append(text(S(m.must), y + 128, `The option to decline adds ${usd(m.adds, 3)}`, 'cf-strong', 'end'));
      plot.replaceChildren(legend([['cf-area', 'var(--cf-ink)', 'Decision'], ['cf-rule', 'var(--cf-ink)', 'Better choice'], ['cf-rule cf-broken', 'var(--cf-ink-3)', 'Other choice'], ['cf-ring', '', 'Demand is revealed'], ['cf-area', 'var(--cf-value)', 'Value lost']]), svg);
    };
  };
  ALT.decline = 'Decision tree in millions of dollars. At time 0, the firm decides whether to pay $4 for research. Not paying is worth $0. Paying is worth −$1.025. '
    + 'At time 1, demand is strong or weak, each with probability 0.5, and the firm decides whether to pay $8 to launch. If demand is strong, launching is worth +$6.545, because $16 arrives at time 2, and declining is worth $0. '
    + 'If demand is weak, launching is worth −$4.364, because only $4 arrives at time 2, and declining is worth $0. The better choices are to launch when demand is strong and to decline when it is weak. '
    + 'Valued at time 0 after paying for the research, a firm that must launch in both states has −$3.008, and a firm that may decline has −$1.025. The option to decline adds $1.983.';

  // ---------- start ----------
  const start = () => {
    if (STATIC) document.documentElement.classList.add('cf-static');
    document.querySelectorAll('.companion-figure[data-figure]').forEach((el) => {
      const make = FIGURES[el.dataset.figure];
      if (!make) { console.error('companion-figures: unknown figure ' + el.dataset.figure); return; }
      const body = h('div', { class: 'cf-body' });
      try {
        const draw = make(body);
        el.append(body); el.classList.add('cf-ready');
        let last = 0;
        const fit = () => { const w = Math.round(body.clientWidth); if (w && w !== last) { last = w; draw(w); } };
        fit();
        // A figure inside a closed box has no width until the reader opens it, so watch for the change
        new ResizeObserver(fit).observe(body);
      } catch (e) { body.remove(); el.classList.remove('cf-ready'); console.error('companion-figures: ' + el.dataset.figure, e); }
    });
  };
  window.CompanionFigures = { models: { lemons, claim, receipts, payout, news, risky, cases, decision, timing, template, bond, covenant, contract, allocation, measures, variance, car, cashBridge, inventory, press, cohorts, bins, weighted, npv, launch } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
