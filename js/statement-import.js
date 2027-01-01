// Reads bank and card statements in the browser. Nothing here sends data anywhere.
// Excel/CSV: pass rows (arrays of cell values). PDF: pass text items per page, from pdf.js.
(function (root) {
  const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
  const money = (v) => {
    const n = Number(String(v ?? '').replace(/INR|₹|,|\s|[CD]r\.?/gi, ''));
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
  };
  const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const real = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCMonth() === m - 1 && t.getUTCDate() === +d ? t.toISOString().slice(0, 10) : ''; };
  function isoDate(v) {
    if (typeof v === 'number') return v > 36000 && v < 73000 ? new Date(Math.round((Math.floor(v) - 25569) * 864e5)).toISOString().slice(0, 10) : ''; // Excel's own day number
    const t = clean(v).replace(/[ T]\d{1,2}:\d{2}.*$/, '');
    let m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/); // always day first
    if (m) return real(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
    m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (m) return real(+m[1], +m[2], +m[3]);
    m = t.match(/^(\d{1,2})[-/ ]([A-Za-z]{3})[a-z]*[-/ ,]+(\d{4}|\d{2})$/);
    return m && MON.includes(m[2].toLowerCase()) ? real(m[3].length === 2 ? 2000 + +m[3] : +m[3], MON.indexOf(m[2].toLowerCase()) + 1, +m[1]) : '';
  }

  // "UPI/SWIGGY INS/XXmart@axb/..." and "PTMZOMATO LIMITED, NEW DELHI, IND" → a short shop name
  function shopName(text) {
    const t = clean(text);
    const upi = t.match(/^UPI\/([^/]+)/i);
    if (upi) return clean(upi[1]);
    const bill = t.match(/^BIL\/(?:BPAY|INFT)\/[^/]+\/(.+)$/i);
    if (bill) return clean(bill[1].split('/').filter((p) => !/^(BBPS|Self)$/i.test(p))[0] || t);
    const neft = t.match(/^(?:NEFT|IMPS|RTGS)-[^-]+-([^-]+)/i);
    if (neft) return clean(neft[1]);
    return clean(t.split(',')[0].replace(/^(PTM|PYU|RSP|PAY(?=[A-Z]{5}))/, '')) || t;
  }

  function kindOf(text, out) {
    const t = clean(text);
    if (/CC ?BillPay|PAYMENT RECEIVED|BBPS\/.*(CREDI|CARD)|PAVC/i.test(t)) return 'card-payment';
    if (/\bFD\b.*(no\.|clos)|TRF TO FD/i.test(t)) return 'own-transfer';
    if (/SALARY/i.test(t) && !out) return 'income';
    if (!out && /Int\.Pd/i.test(t)) return 'income';
    if (/Amortization/i.test(t)) return 'emi';
    return out ? 'spending' : 'money-in';
  }

  const entry = (date, text, out, inn, ref, extra) => ({
    date, text: clean(text), shop: shopName(text), amount: out || inn,
    direction: out ? 'out' : 'in', ref: clean(ref), kind: kindOf(text, out > 0), ...extra
  });
  const upiRef = (text) => (clean(text).replace(/ /g, '').match(/\/(\d{12})\//) || [])[1] || '';
  const near = (a, b) => Math.abs(a - b) < 0.015;

  function checkCard(rows, totals) {
    const sum = (d) => rows.filter((r) => r.direction === d).reduce((s, r) => s + r.amount, 0);
    return { ok: near(sum('out'), totals.out) && near(sum('in'), totals.in), totalOut: sum('out'), totalIn: sum('in') };
  }
  function checkBank(rows) {
    const bad = rows.filter((r, i) => i && !near(rows[i - 1].balance + (r.direction === 'in' ? r.amount : -r.amount), r.balance));
    return { ok: rows.length > 0 && !bad.length, badRows: bad.length };
  }

  function parseRows(rows) {
    const has = (r, re) => r.some((c) => re.test(clean(c)));
    const head = rows.findIndex((r) => has(r, /^Transaction Date$/i) && has(r, /^(Transaction Remarks|Details)$/i));
    if (head < 0) return parseTable(rows);
    const col = (re) => rows[head].findIndex((c) => re.test(clean(c)));
    const date = col(/^Transaction Date$/i);
    const out = [];
    if (col(/^Transaction Remarks$/i) >= 0) {
      const text = col(/^Transaction Remarks$/i), w = col(/^Withdrawal/i), d = col(/^Deposit/i), b = col(/^Balance/i);
      const raw = [];
      for (const r of rows.slice(head + 1)) {
        if (isoDate(r[date])) raw.push([isoDate(r[date]), clean(r[text]), money(r[w]), money(r[d]), money(r[b])]);
        else if (raw.length && clean(r[text]) && r.every((c, i) => i === text || !clean(c))) raw[raw.length - 1][1] += clean(r[text]); // long remarks spill into the next row
        else if (/^Legends/i.test(clean(r.find((c) => clean(c))))) break;
      }
      for (const [dt, t, wd, dp, bal] of raw) out.push(entry(dt, t, wd, dp, upiRef(t), { balance: bal }));
      return { layout: 'ICICI account', rows: out, check: checkBank(out) };
    }
    const text = col(/^Details$/i), a = col(/^Amount/i), ref = col(/^Reference/i);
    for (const r of rows.slice(head + 1)) {
      if (!isoDate(r[date])) continue;
      const cr = /Cr\.?\s*$/i.test(clean(r[a])), n = money(r[a]);
      out.push(entry(isoDate(r[date]), r[text], cr ? 0 : n, cr ? n : 0, r[ref]));
    }
    const total = (re) => { for (const r of rows) { const i = r.findIndex((c) => re.test(clean(c))); if (i >= 0) return money(r.slice(i + 1).find((c) => clean(c))); } return 0; };
    return { layout: 'ICICI card', rows: out, check: checkCard(out, { out: total(/^Purchases and Other/i), in: total(/^Payments and Other/i) }) };
  }

  // Any other sheet: a date column, and either one amount column or separate paid-out and paid-in columns
  function parseTable(rows) {
    const re = { date: /^(date|txn date|value date|transaction date|posting date|entry_date)$/i, amount: /^(amount|amt|spent|cost|price|value|amount ?\(?(inr|rs\.?|₹)\)?)$/i, out: /^(debit|withdrawal|paid out|dr)\b/i, in: /^(credit|deposit|paid in|cr)\b/i,
      text: /^(description|details?|narration|particulars|remarks?|note|notes|item|merchant|transaction remarks)$/i, sub: /^(sub-?_? ?category|detail)$/i, cat: /^category$/i, type: /^type$/i, ref: /(ref|chq|cheque)/i };
    const find = (r, k) => r.findIndex((c) => re[k].test(clean(c)));
    const head = rows.findIndex((r) => find(r, 'date') >= 0 && (find(r, 'amount') >= 0 || find(r, 'out') >= 0));
    if (head < 0) return null;
    const h = rows[head], c = Object.fromEntries(Object.keys(re).map((k) => [k, find(h, k)]));
    if (c.sub >= 0 && c.sub === c.text) { const other = h.findIndex((x, i) => i !== c.sub && re.text.test(clean(x))); if (other >= 0) c.text = other; }
    const out = [];
    for (const r of rows.slice(head + 1)) {
      const date = isoDate(r[c.date]);
      if (!date) continue;
      let o = c.out >= 0 ? money(r[c.out]) : 0, i = c.in >= 0 ? money(r[c.in]) : 0;
      if (c.out < 0) { const n = money(r[c.amount]); if (n < 0 || /Cr\.?\s*$/i.test(clean(r[c.amount]))) i = Math.abs(n); else o = n; }
      if (!(o > 0) && !(i > 0)) continue;
      const sub = clean(r[c.sub >= 0 ? c.sub : c.cat]), text = clean(r[c.text]) || sub || 'No description', type = clean(r[c.type]);
      const own = /^(expense|income|savings|payoff)$/i.test(type) ? type[0].toUpperCase() + type.slice(1).toLowerCase() : '';
      out.push(entry(date, text, o, i, c.ref >= 0 ? r[c.ref] : '', { sub, type: own, ...(own && { kind: own === 'Income' ? 'income' : 'spending' }) }));
    }
    return out.length ? { layout: 'Sheet', rows: out, check: null } : null;
  }

  // pages: [[{ x, y, s }]] with y measured from the top of the page
  function parsePdf(pages) {
    const lines = pages.map((items) => {
      const ls = [];
      for (const it of items.filter((i) => clean(i.s)).sort((p, q) => p.y - q.y || p.x - q.x)) {
        const l = ls.find((k) => Math.abs(k.y - it.y) < 2.5);
        if (l) l.items.push(it); else ls.push({ y: it.y, items: [it] });
      }
      ls.forEach((l) => l.items.sort((p, q) => p.x - q.x));
      return ls;
    });
    const all = lines.flat().map((l) => l.items.map((i) => clean(i.s)).join(' '));
    if (all.some((l) => /Reward Points/i.test(l))) return parseCardPdf(lines, all);
    if (all.some((l) => /Transaction Remarks/i.test(l))) return parseBankPdf(lines);
    return null;
  }

  function parseCardPdf(lines, all) {
    const out = []; let cur = null, detailX = 0, amountX = 0;
    for (const l of lines.flat()) {
      const t = l.items.map((i) => clean(i.s)).join(' ');
      if (/Reward Points/i.test(t)) { detailX = l.items.find((i) => /^Details/i.test(clean(i.s))).x; amountX = l.items.find((i) => /^Amount/i.test(clean(i.s))).x; continue; }
      if (!amountX) continue;
      const details = l.items.filter((i) => i.x >= detailX - 3 && i.x < amountX - 3).map((i) => clean(i.s)).join(' ');
      const d = isoDate(l.items[0].s);
      if (d) {
        const rest = l.items.filter((i) => i.x >= amountX - 3).map((i) => clean(i.s)).join(' ');
        const m = rest.match(/^([\d.,]+)\s*([CD])r\.?\s+\S+\s+(\d+)/i);
        if (!m) { cur = null; continue; }
        cur = { d, t: details, n: money(m[1]), cr: /c/i.test(m[2]), ref: m[3] }; out.push(cur);
      } else if (cur && details) cur.t += ' ' + details;
    }
    const total = (re) => { const l = all.find((x) => re.test(x)); return l ? money((l.match(/INR\s*([\d.,]+)/) || [])[1]) : 0; };
    const rows = out.map((r) => entry(r.d, r.t, r.cr ? 0 : r.n, r.cr ? r.n : 0, r.ref));
    return { layout: 'ICICI card', rows, check: checkCard(rows, { out: total(/Purchases and Other/i), in: total(/Payments and Other/i) }) };
  }

  function parseBankPdf(lines) {
    const out = []; let cols = null;
    for (const page of lines) {
      const head = page.find((l) => l.items.some((i) => /Remarks/i.test(i.s)));
      if (!head) continue;
      const hs = page.filter((l) => Math.abs(l.y - head.y) < 20).flatMap((l) => l.items);
      const mid = (re) => { const i = hs.find((h) => re.test(clean(h.s))); return i.x + (i.w || 0) / 2; };
      cols = { w: mid(/^Withdrawal/i), d: mid(/^Deposit/i), b: mid(/^Balance/i) };
      const body = page.filter((l) => l.y > head.y + 8);
      const starts = body.map((l, i) => (l.items.some((it) => /^\d{2}\.\d{2}\.\d{4}$/.test(clean(it.s))) ? i : -1)).filter((i) => i >= 0);
      starts.forEach((s, k) => {
        const l = body[s], dt = l.items.find((i) => /^\d{2}\.\d{2}\.\d{4}$/.test(clean(i.s)));
        const nums = l.items.filter((i) => i.x > dt.x + 20 && /^[\d,]+\.\d{2}$/.test(clean(i.s)));
        const v = { w: 0, d: 0, b: 0 };
        for (const n of nums) { const c = n.x + (n.w || 0) / 2; const key = Object.keys(cols).sort((p, q) => Math.abs(cols[p] - c) - Math.abs(cols[q] - c))[0]; v[key] = money(n.s); }
        // the remark starts on the line after the date; the line before the date is only a short name
        const end = k + 1 < starts.length ? starts[k + 1] - 1 : body.length, parts = [];
        for (const r of body.slice(s + 1, end)) {
          const t = r.items.filter((i) => !nums.includes(i)).map((i) => clean(i.s)).join(' ');
          if (/icici\.bank\.in|Dial your Bank|Please call|Never share|^Total/i.test(t) || r.y - body[s].y > 75) break;
          parts.push(t);
        }
        const t = parts.join('');
        out.push(entry(isoDate(dt.s), t, v.w, v.d, upiRef(t), { balance: v.b }));
      });
    }
    return { layout: 'ICICI account', rows: out, check: checkBank(out) };
  }

  // Finds entries that are already in the tool. entries: [{ id, date, amount, label }]
  // Returns a Map: row → { level: 'same' | 'combined' | 'split', entries }.
  // 'combined' and 'split' are likely matches the person should confirm.
  function matchEntries(rows, entries) {
    const day = (d) => Date.parse(d) / 864e5;
    const found = new Map(), used = new Set();
    const open = (e) => !used.has(e.id);
    const income = (x) => x.type === 'Income' || x.kind === 'income';
    const todo = rows.filter((r) => r.kind === 'spending' || r.kind === 'emi');
    const pairs = [];
    [...todo, ...rows.filter((r) => r.kind === 'income')].forEach((r) => entries.forEach((e) => {
      if (income(r) !== income(e)) return;
      const gap = Math.abs(day(r.date) - day(e.date)), diff = Math.abs(r.amount - e.amount);
      if (gap <= 3 && diff <= 1) pairs.push({ r, e, score: gap + diff / 10 });
    }));
    pairs.sort((a, b) => a.score - b.score).forEach(({ r, e }) => {
      if (!found.has(r) && open(e)) { found.set(r, { level: 'same', entries: [e] }); used.add(e.id); }
    });
    // smallest group whose amounts add up to the target
    const group = (list, target, max) => {
      const go = (from, left, need) => {
        if (!need) return Math.abs(left) <= 2 ? [] : null;
        for (let i = from; i < list.length; i++) {
          if (list[i].amount > left + 2) continue;
          const rest = go(i + 1, left - list[i].amount, need - 1);
          if (rest) return [list[i], ...rest];
        }
        return null;
      };
      for (let n = 2; n <= max; n++) { const g = go(0, target, n); if (g) return g; }
      return null;
    };
    for (const gap of [0, 1]) {
      for (const e of entries.filter((x) => open(x) && !income(x))) {
        const g = group(todo.filter((r) => !found.has(r) && Math.abs(day(r.date) - day(e.date)) <= gap), e.amount, 4);
        if (g) { g.forEach((r) => found.set(r, { level: 'combined', entries: [e] })); used.add(e.id); }
      }
      for (const r of todo.filter((x) => !found.has(x))) {
        const g = group(entries.filter((e) => open(e) && !income(e) && Math.abs(day(r.date) - day(e.date)) <= gap), r.amount, 3);
        if (g) { found.set(r, { level: 'split', entries: g }); g.forEach((e) => used.add(e.id)); }
      }
    }
    return found;
  }

  const api = { matchEntries, parseRows, parsePdf, shopName, isoDate };
  if (typeof module !== 'undefined') module.exports = api; else root.StatementImport = api;
})(this);
