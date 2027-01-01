/* Import: read a statement or sheet on this device, check every row, then add the ones you want. */
let readerReady = null;
function loadSheetReader() {
  return readerReady || (readerReady = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'vendor/xlsx.full.min.js';
    s.onload = () => resolve(window.XLSX);
    s.onerror = () => { readerReady = null; s.remove(); reject(new Error('reader')); };
    document.head.append(s);
  }));
}
async function readTable(file) {
  const XLSX = await loadSheetReader();
  const csv = /\.(csv|txt)$/i.test(file.name);
  const book = csv ? XLSX.read(await file.text(), { type: 'string', raw: true }) : XLSX.read(await file.arrayBuffer());
  const tables = book.SheetNames.map(n => XLSX.utils.sheet_to_json(book.Sheets[n], { header: 1, raw: true, defval: '' }));
  return tables.find(t => t.length > 1) || [];
}
async function readPdf(file, password) {
  const at = name => new URL(`vendor/${name}`, document.baseURI).href;
  const pdf = await import(at('pdf.min.mjs'));
  await import(at('pdf.worker.min.mjs')); // runs here in the page, so nothing leaves the device
  const task = pdf.getDocument({ data: new Uint8Array(await file.arrayBuffer()), password, isEvalSupported: false, verbosity: 0 });
  const doc = await task.promise, pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i), height = page.getViewport({ scale: 1 }).height;
    pages.push((await page.getTextContent()).items.map(t => ({ s: t.str, x: t.transform[4], y: height - t.transform[5], w: t.width })));
  }
  await task.destroy();
  return pages;
}

// Shops that often sell more than one kind of thing
const MIXED = /swiggy (ins|gro)|instamart|blinkit|zepto|big ?basket|jio ?mart|d-?mart|super ?mar|hyper|grocer|provision|reliance (fresh|smart)|amazon|flipkart|\bmore\b/i;
// What a shop usually sells → words to look for in your own sub-category names
const SHOP_WORDS = [
  [/swiggy (ins|gro)|instamart|blinkit|zepto|big ?basket|jio ?mart|d-?mart|super ?mar|hyper|grocer|provision|licious|reliance (fresh|smart)/i, /provision|grocer/i],
  [/fruit|vegetable/i, /fruit|vegetable/i],
  [/swiggy|zomato|restaurant|cafe|dominos|jubilant|pizza|kfc|mcdonald|eat ?good|hotel|biryani/i, /^food$|dining|eating/i],
  [/hungerbox|bakery|tea |coffee|snack/i, /snack|^food$/i],
  [/petrol|petro |fuel|indian oil|bharat pet|hindustan pet|fastag|uber|ola |rapido|metro|irctc/i, [/fuel/i, /office travel/i, /transport|commut/i, /travel/i]],
  [/makemytrip|ibibo|indigo|airbnb|oyo|cleartrip|yatra/i, /^travel$|holiday|trip/i],
  [/pharma|hospital|clinic|medic|apollo|dental|diagnostic|\bdr\b/i, /medic|health/i],
  [/tyre|motors|car service|garage/i, /vehicle/i],
  [/firstcry|toys|school|kids/i, /^children$|kids/i],
  [/netflix|spotify|youtube|google (play|one)|prime|hotstar|claude|openai|subscription|udemy/i, /subscri/i],
  [/jio|airtel|vodafone|\bvi\b|tata play|dth|prepaid/i, /mobile/i], [/broadband|fibernet|act fiber|internet/i, /internet/i],
  [/electric|tangedco|bescom|tneb/i, /electric/i], [/\bgas\b|indane|hp gas/i, /^gas$/i],
  [/salon|urban ?(clap|company)|spa\b|nykaa/i, /personal care/i], [/insurance|prudential|\blic\b|policy/i, /insurance/i],
  [/amazon|flipkart|myntra|croma|ikea/i, /purchase|shopping/i], [/bookmyshow|pvr|inox|turf/i, /^fun$|entertain/i],
];
const shopKey = shop => shop.toUpperCase().replace(/[^A-Z ]/g, '').trim().slice(0, 24);

function suggester(app, entries, learned) {
  const saved = store.get(SHOPS_KEY, {});
  const has = k => TYPES.some(type => app.groups[type].some(g => g.subs.some(s => subKey(type, s) === k)));
  return row => {
    const key = shopKey(row.shop);
    if (row.sub) { const types = row.type ? [row.type] : TYPES; for (const t of types) { const s = app.groups[t].flatMap(g => g.subs).find(x => x.toLowerCase() === row.sub.toLowerCase()); if (s) return subKey(t, s); } }
    if (saved[key] && has(saved[key])) return saved[key];
    if (learned[key]) return learned[key];
    const words = key.split(' ').filter(w => w.length > 4);
    if (words.length) { const t = entries.find(e => e.notes && (row.direction === 'in') === (e.type === 'Income') && words.some(w => e.notes.toUpperCase().includes(w))); if (t && has(subKey(t.type, t.sub))) return subKey(t.type, t.sub); }
    if (row.direction === 'in') return '';
    for (const [shop, mine] of SHOP_WORDS) if (shop.test(`${row.shop} ${row.text}`)) for (const name of [mine].flat()) for (const t of ['Expense', 'Payoff']) { const s = app.groups[t].flatMap(g => g.subs).find(x => name.test(x)); if (s) return subKey(t, s); }
    return '';
  };
}

const LEFT_OUT = { 'card-payment': 'Card payment', 'own-transfer': 'Transfer between your accounts', 'money-in': 'Money in or refund', income: 'Income' };
const centsLeft = row => Math.round((row.amount - sum(row.parts.slice(0, -1), p => money(p.amount))) * 100) / 100;

function ImportPage() {
  const app = useApp();
  const [file, setFile] = useState(null);
  const [rows, setRows] = useState(null);
  const [info, setInfo] = useState(null);
  const [problem, setProblem] = useState('');
  const [locked, setLocked] = useState(null); // 'ask' | 'wrong'
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [remember, setRemember] = useState(true);
  const [over, setOver] = useState(false);
  const input = useRef(null);

  async function open(f, pass) {
    if (!f) return;
    setFile(f); setRows(null); setProblem(''); setLocked(null); setBusy(true);
    try {
      let parsed;
      if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') {
        const pages = await readPdf(f, pass);
        if (!pages.some(p => p.some(t => t.s.trim()))) throw new Error('scan');
        parsed = StatementImport.parsePdf(pages);
      } else parsed = StatementImport.parseRows(await readTable(f));
      if (!parsed || !parsed.rows.length) throw new Error('layout');
      const dates = parsed.rows.map(r => r.date).sort(), months = [];
      for (let m = addDays(dates[0], -4).slice(0, 7); m <= addDays(dates[dates.length - 1], 4).slice(0, 7) && months.length < 24; m = addMonths(m, 1)) months.push(m);
      if (!await app.loadMonths(months)) throw new Error('entries');
      setInfo({ layout: parsed.layout, check: parsed.check, months, from: dates[0], to: dates[dates.length - 1] });
      setRows(parsed.rows.map(r => ({ ...r, key: uid(), id: newTxnId() })));
      setPassword('');
    } catch (e) {
      if (e?.name === 'PasswordException') setLocked(pass ? 'wrong' : 'ask');
      else {
        console.error('[IMPORT]', e?.message);
        setProblem({
          scan: "This PDF is a picture of a statement, so there's no text to read. Download the PDF or Excel from your bank's website instead.",
          layout: "I couldn't find a list of payments in this file. It needs a date column and an amount column. ICICI account and card statements work as Excel or PDF. For other banks, use Excel or CSV.",
          entries: "Your saved entries didn't load, so I can't check for ones you've already entered. Try again.",
          reader: "The file reader didn't load. Check your connection and try again.",
        }[e?.message] || "This file couldn't be read. Try the Excel version, or download it again from your bank.");
      }
    }
    setBusy(false);
  }

  // Work out each row's first state once the rows and the saved entries are both here
  const prepared = useRef(null);
  useEffect(() => {
    if (!rows || prepared.current === info) return;
    prepared.current = info;
    const entries = info.months.flatMap(app.txOf).filter(t => !isCardBill(t));
    const found = StatementImport.matchEntries(rows, entries);
    const learned = {};
    found.forEach((m, r) => { if (m.level === 'same') learned[shopKey(r.shop)] = subKey(m.entries[0].type, m.entries[0].sub); });
    const suggest = suggester(app, [...entries, ...[0, -1, -2].flatMap(n => app.txOf(addMonths(thisMonth(), n)))], learned);
    const order = list => [...list].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    setRows(order(rows.map(r => {
      const match = found.get(r), sub = match?.level === 'same' ? subKey(match.entries[0].type, match.entries[0].sub) : suggest(r);
      const spending = r.kind === 'spending' || r.kind === 'emi';
      const state = match ? (match.level === 'same' ? 'same' : 'maybe') : !spending ? 'out' : r.kind === 'emi' || !sub ? 'ask' : 'new';
      return { ...r, match, pick: r.kind === 'emi' && !match ? '' : sub, state, on: state === 'new', parts: null, open: false };
    })));
  }, [rows, info]);

  const list = rows && prepared.current === info ? rows : null;
  const patch = (key, part) => setRows(rs => rs.map(r => (r.key === key ? { ...r, ...(typeof part === 'function' ? part(r) : part) } : r)));
  const good = r => (r.parts ? r.parts.every(p => p.sub) && r.parts.slice(0, -1).every(p => money(p.amount) > 0) && centsLeft(r) > 0 : !!r.pick);
  const chosen = (list || []).filter(r => r.on);
  const entriesOf = r => (r.parts
    ? r.parts.map((p, i) => ({ id: p.id, sub: p.sub, amount: i === r.parts.length - 1 ? centsLeft(r) : money(p.amount), notes: p.notes || r.shop }))
    : [{ id: r.id, sub: r.pick, amount: r.amount, notes: r.shop }]
  ).map(e => { const [type, sub] = e.sub.split('::'); return { ...e, type, sub, date: r.date }; });
  const ready = chosen.filter(good), unready = chosen.length - ready.length, adding = ready.flatMap(entriesOf);
  const count = s => (list || []).filter(r => r.state === s).length;

  function tick(r, on) { patch(r.key, { on }); }
  function choose(r, pick) { patch(r.key, { pick, on: !!pick, state: r.state === 'ask' && pick ? 'new' : r.state }); }
  const part = sub => ({ key: uid(), id: newTxnId(), sub: sub || '', amount: '', notes: '' });
  const split = r => patch(r.key, x => ({ open: true, on: true, state: x.state === 'ask' ? 'new' : x.state, parts: x.parts || [part(), part(x.pick)] }));

  async function add() {
    if (unready) { app.toast(`${unready} ticked ${unready === 1 ? 'row needs' : 'rows need'} a sub-category or a finished split.`, true); return; }
    setBusy(true);
    const done = await app.addEntries(adding);
    setBusy(false);
    const saved = ready.filter(r => entriesOf(r).every(e => done.has(e.id)));
    if (remember) { const shops = store.get(SHOPS_KEY, {}); saved.filter(r => !r.parts).forEach(r => { const k = shopKey(r.shop); if (k) shops[k] = r.pick; }); store.set(SHOPS_KEY, shops); }
    const keys = new Set(saved.map(r => r.key));
    setRows(rs => rs.map(r => (keys.has(r.key) ? { ...r, on: false, open: false, state: 'added' } : r)));
    app.toast(saved.length === ready.length ? `Added ${adding.length} ${adding.length === 1 ? 'entry' : 'entries'}, ${inrExact(sum(adding, e => e.amount))}` : 'Not added. Your choices are still here. Try again.', saved.length !== ready.length);
  }
  async function leave(to) {
    if (chosen.length && !await app.confirm({ title: 'Leave without adding?', text: `${chosen.length} ticked ${chosen.length === 1 ? "row hasn't" : "rows haven't"} been added yet.`, yes: 'Leave', red: true })) return;
    to();
  }
  const chooser = <input ref={input} type="file" hidden accept=".pdf,.xls,.xlsx,.csv" onChange={e => { const f = e.target.files[0]; e.target.value = ''; open(f); }} />;
  const head = <header className="head"><h1>Import Excel or PDF</h1><button type="button" className="lnk" onClick={() => leave(() => app.go('home'))}>Back to Home</button>{chooser}</header>;

  if (!list) return (
    <>
      {head}
      <section className="card col">
        <div className={`drop${over ? ' over' : ''}`} onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); open(e.dataTransfer.files[0]); }}>
          <h2>{busy ? `Reading ${file?.name}…` : 'Choose a bank statement, card statement or your own sheet'}</h2>
          <p className="mut">Excel, CSV or PDF. It's read on this device and the file isn't uploaded. Nothing is saved until you check the list.</p>
          <button type="button" className="btn" disabled={busy} onClick={() => input.current.click()}>Choose a file</button>
        </div>
        {problem && <div className="note err" role="alert">{problem}</div>}
        {locked && <form className="col" onSubmit={e => { e.preventDefault(); open(file, password); }}>
          <Field label={locked === 'wrong' ? "That password didn't work. Try again" : `${file.name} needs its password`}><input className="in" type="password" autoFocus autoComplete="off" value={password} onChange={e => setPassword(e.target.value)} /></Field>
          <div className="row"><button className="btn" disabled={!password || busy}>Open</button><span className="sm mut">Used once on this device and not kept.</span></div>
        </form>}
      </section>
    </>
  );

  const stats = [[list.length, 'rows found'], [count('new'), 'new'], [count('ask'), count('ask') === 1 ? 'needs a sub-category' : 'need a sub-category'], [count('maybe'), 'probably entered'], [count('same'), 'already entered'], ...(count('added') ? [[count('added'), 'added now']] : [])];
  return (
    <>
      {head}
      <section className="card row wrap sb" style={{ gap: '16px 36px' }}>
        <div className="col" style={{ gap: 8 }}>
          <div><h2 style={{ overflowWrap: 'anywhere' }}>{file.name}</h2><div className="md mut">{info.layout}, {dayName(info.from)} to {dayName(info.to, true)}. Read on this device. The file isn't uploaded.</div></div>
          {info.check && (info.check.ok ? <div className="md ok b">The amounts match the statement's own totals</div> : <div className="md bad b">The amounts don't match the statement's own totals. Check the rows carefully.</div>)}
          <button type="button" className="btn alt" style={{ alignSelf: 'flex-start' }} onClick={() => leave(() => input.current.click())}>Choose another file</button>
        </div>
        <div className="row wrap" style={{ gap: '12px 32px', alignItems: 'flex-start' }}>{stats.map(([n, label]) => <div key={label}><strong style={{ fontSize: 26, lineHeight: 1.1, display: 'block' }}>{n}</strong><span className="md mut">{label}</span></div>)}</div>
      </section>
      <section className="card flat">
        <table className="t imp">
          <thead><tr><th style={{ width: 50 }}>Add</th><th style={{ width: 84 }}>Date</th><th>Statement text</th><th className="r">Amount</th><th style={{ width: 218 }}>Sub-category</th><th style={{ width: 190 }}>Status</th><th style={{ width: 92 }}>Split</th></tr></thead>
          <tbody>{list.map(r => <ImportRow key={r.key} r={r} app={app} tick={tick} choose={choose} split={split} patch={patch} part={part} good={good(r)} />)}</tbody>
        </table>
        <div className="row wrap sb" style={{ padding: 16, position: 'sticky', bottom: app.phone ? 68 : 0, background: 'var(--card)', borderTop: '1px solid var(--line)' }}>
          <label className="row"><input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />Remember these sub-categories for next time</label>
          <div className="row wrap"><strong>{inrExact(sum(adding, e => e.amount))}</strong><button type="button" className="btn" disabled={!chosen.length || busy} onClick={add}>{busy ? 'Adding…' : `Add ${adding.length} ${adding.length === 1 ? 'entry' : 'entries'}`}</button></div>
        </div>
      </section>
    </>
  );
}

function ImportRow({ r, app, tick, choose, split, patch, part, good }) {
  const label = `${r.shop}, ${inrExact(r.amount)}`, added = r.state === 'added', off = !r.on && r.state !== 'ask' && r.state !== 'new';
  const matched = r.match?.entries || [];
  const status = {
    new: <><span className="ok b">New</span>{MIXED.test(`${r.shop} ${r.text}`) && !r.parts && <div className="sm mut">May be mixed</div>}</>,
    ask: <span className="warn b">{r.kind === 'emi' ? 'EMI: choose where it goes' : 'Needs a sub-category'}</span>,
    same: 'Already entered', added: <span className="ok b">Added</span>,
    maybe: <><span className="b">Probably entered</span><div className="sm">{r.match?.level === 'split' ? `In ${matched.length} parts: ` : 'Together with others: '}{matched.map(t => `${t.sub} ${inrExact(t.amount)}`).join(', ')}</div></>,
    out: `Left out${r.direction === 'in' ? ', not spending' : ''}`,
  }[r.state];
  const setPart = (key, v) => patch(r.key, x => ({ parts: x.parts.map(p => (p.key === key ? { ...p, ...v } : p)) }));
  const left = r.parts ? centsLeft(r) : 0;
  return (
    <>
      <tr className={r.open ? 'open' : r.on && !good ? 'ask' : r.state === 'ask' && !r.on ? 'ask' : off || added ? 'off' : ''}>
        <td><input type="checkbox" aria-label={`Add ${label}`} checked={r.on} disabled={added} onChange={e => tick(r, e.target.checked)} /></td>
        <td className="nw only-desk" style={{ display: undefined }}>{Number(r.date.slice(8))} {MONTHS[numOf(r.date) - 1]}</td>
        <td title={r.text}><div style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{r.shop}</div><span className="only-phone sm mut">{dayName(r.date)}</span></td>
        <td className="r b nw">{r.direction === 'in' ? '+' : ''}{inrExact(r.amount)}</td>
        <td className="w">{r.open ? <strong>Splitting below</strong> : r.parts ? r.parts.map((p, i) => <div key={p.key} className="md">{p.sub.split('::')[1] || 'Choose one'} <strong>{inrExact(i === r.parts.length - 1 ? left : money(p.amount))}</strong></div>)
          : added || (off && !r.on) ? <span>{r.state === 'out' ? LEFT_OUT[r.kind] || 'Left out' : matched.length && r.state !== 'added' ? [...new Set(matched.map(t => t.sub))].join(', ') : r.pick.split('::')[1]}</span>
            : <SubSelect aria-label={`Sub-category for ${label}`} value={r.pick} onChange={v => choose(r, v)} types={r.direction === 'in' ? ['Income'] : ['Expense', 'Savings', 'Payoff']} />}</td>
        <td className="w">{status}</td>
        <td className="w">{!added && !r.open && r.direction === 'out' && (r.on || r.state === 'ask' || r.state === 'new') && <button type="button" className="lnk" aria-label={`Split ${label}`} onClick={() => split(r)}>{r.parts ? 'Edit split' : 'Split'}</button>}</td>
      </tr>
      {r.open && <tr className="open"><td className="only-desk" /><td className="full" colSpan={6} style={{ padding: app.phone ? undefined : '4px 10px 16px' }}>
        <div className="col" style={{ gap: 12 }}>
          <strong>Split {inrExact(r.amount)} between sub-categories</strong>
          {r.parts.map((p, i) => { const last = i === r.parts.length - 1; return (
            <div className="part" key={p.key}>
              <SubSelect className="in" aria-label={`Part ${i + 1} sub-category`} value={p.sub} onChange={sub => setPart(p.key, { sub })} types={['Expense', 'Savings', 'Payoff']} />
              {last ? <strong className={left > 0 ? 'r' : 'r bad'} style={{ width: 120, paddingRight: 12 }}>{left < 0 ? '-' : ''}{inrExact(Math.abs(left))}</strong> : <input className="in r b" style={{ width: 120 }} inputMode="decimal" placeholder="₹" aria-label={`Part ${i + 1} amount`} value={p.amount} onChange={e => setPart(p.key, { amount: e.target.value.replace(/[^0-9.]/g, '') })} />}
              <input className="in" style={{ width: 180 }} placeholder="Note (optional)" aria-label={`Part ${i + 1} note`} value={p.notes} onChange={e => setPart(p.key, { notes: e.target.value })} />
              {last ? <span className="sm mut">{left > 0 ? "What's left, filled in for you" : left < 0 ? 'The other parts add up to too much' : 'Nothing left for this part'}</span> : r.parts.length > 2 && <button type="button" className="lnk md" onClick={() => patch(r.key, x => ({ parts: x.parts.filter(q => q.key !== p.key) }))}>Remove</button>}
            </div>
          ); })}
          <div className="row wrap sb">
            <div className="row" style={{ gap: 20 }}><button type="button" className="lnk md" onClick={() => patch(r.key, x => ({ parts: [...x.parts.slice(0, -1), part(), x.parts[x.parts.length - 1]] }))}>Add another part</button><button type="button" className="lnk md" onClick={() => patch(r.key, x => ({ parts: null, open: false, on: !!x.pick, state: x.pick ? x.state : 'ask' }))}>Don't split</button></div>
            <button type="button" className="btn alt" disabled={!good} onClick={() => patch(r.key, { open: false })}>Done</button>
          </div>
        </div>
      </td></tr>}
    </>
  );
}
