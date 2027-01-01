/* Budget: one amount per sub-category per month, for any year. */
// Typing keeps its own text; the amount is taken when you leave the box or press Enter
function MoneyCell({ value, onCommit, ...rest }) {
  const [text, setText] = useState(null);
  const commit = () => { if (text === null) return; const clean = cleanAmount(text); if (clean === '' || /^\d*\.?\d+$/.test(clean)) { const n = money(clean); if (n !== value) onCommit(n); } setText(null); };
  return <input inputMode="decimal" autoComplete="off" value={text ?? num(value)} onFocus={e => { const el = e.target; setText(String(value)); setTimeout(() => el.select(), 0); rest.onPick?.(); }} onChange={e => setText(e.target.value)} onBlur={commit}
    onKeyDown={e => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { setText(String(value)); setTimeout(() => e.target.blur(), 0); } }} {...Object.fromEntries(Object.entries(rest).filter(([k]) => k !== 'onPick'))} />;
}

function BudgetPage() {
  const app = useApp();
  const { phone } = app;
  const [year, setYear] = useState(yearOf(app.month));
  const [m, setM] = useState(numOf(app.month)); // the month shown on a phone and in the summary
  const [pick, setPick] = useState(null);       // { id, m }: the cell the "change several months" panel works on
  const [onward, setOnward] = useState(false);  // phone: change this month only, or to December
  const [busy, setBusy] = useState(false);
  const file = useRef(null);
  const before = year - 1;
  useEffect(() => { app.loadBudgets(year); app.loadMonths(yearMonths(before)); app.loadMonths(yearMonths(year).filter(x => x <= thisMonth())); }, [year, app.attempt]);

  const base = app.budgetsFor(year);
  const edits = app.budgetEdits[year] || {};
  const rows = base.map(b => ({ ...b, saved: b.months, months: b.months.map((v, i) => edits[b.id]?.[i + 1] ?? v) }));
  const changes = rows.flatMap(b => b.months.map((v, i) => ({ id: b.id, month: i + 1, amount: v, was: b.saved[i] })).filter(c => c.amount !== c.was));
  const edit = list => app.setBudgetEdits(all => {
    const next = { ...all[year] };
    list.forEach(({ id, month, amount }) => {
      const row = { ...next[id] };
      if (base.find(b => b.id === id)?.months[month - 1] === amount) delete row[month]; else row[month] = amount;
      if (Object.keys(row).length) next[id] = row; else delete next[id];
    });
    return { ...all, [year]: next };
  });
  const fill = (id, from, to, amount) => edit(Array.from({ length: to - from + 1 }, (_, i) => ({ id, month: from + i, amount })));

  const average = useMemo(() => {
    const used = yearMonths(before).filter(x => app.txOf(x).length), map = {};
    used.flatMap(app.txOf).forEach(t => { const k = subKey(t.type, t.sub); map[k] = (map[k] || 0) + t.amount; });
    return b => (used.length ? (map[subKey(b.type, b.sub)] || 0) / used.length : null);
  }, [before, app.txOf(monthKey(before, 1)), app.txOf(monthKey(before, 6)), app.txOf(monthKey(before, 12)), app.ready(yearMonths(before))]);

  const total = (type, i) => typeBudget(rows, type, i);
  const unplanned = i => total('Income', i) - total('Expense', i) - total('Savings', i) - total('Payoff', i);
  const at = pick && rows.find(b => b.id === pick.id);
  const shownMonth = (!phone && pick?.m) || m, i = shownMonth - 1;
  const savedAt = base.map(b => b.updatedAt).filter(Boolean).sort().pop();

  async function save() {
    setBusy(true);
    try {
      const result = await callServer({ action: 'saveBudget', year, changes: changes.map(({ id, month, amount }) => ({ id, month, amount })) });
      if (!result?.success || result.count === undefined) throw new Error(result?.message);
      const now = new Date().toISOString(), sent = changes;
      app.setBudgets(all => ({ ...all, [year]: all[year].map(b => { const mine = sent.filter(c => c.id === b.id); return mine.length ? { ...b, updatedAt: now, months: b.months.map((v, k) => mine.find(c => c.month === k + 1)?.amount ?? v) } : b; }) }));
      app.setBudgetEdits(all => { // keep anything typed while saving
        const next = { ...all[year] };
        sent.forEach(c => { if (next[c.id]?.[c.month] === c.amount) { next[c.id] = { ...next[c.id] }; delete next[c.id][c.month]; if (!Object.keys(next[c.id]).length) delete next[c.id]; } });
        return { ...all, [year]: next };
      });
      app.toast(`Saved ${sent.length} budget ${sent.length === 1 ? 'amount' : 'amounts'} for ${year}`);
    } catch (e) { console.error('[APP] budget save failed', e); app.toast('Budget not saved. Your changes are still here. Try again.', true); }
    setBusy(false);
  }
  async function copyLastYear() {
    setBusy(true);
    try {
      const result = await callServer({ action: 'getBudgets', year: before });
      if (!result?.success || !result.year) throw new Error();
      edit(result.budgets.flatMap(b => b.months.map((amount, k) => ({ id: b.id, month: k + 1, amount }))));
      app.toast(`${before} amounts filled in. Check them, then save.`);
    } catch { app.toast(`Couldn't load ${before}. Try again.`, true); }
    setBusy(false);
  }
  async function importFile(f) {
    try {
      const table = await readTable(f), head = table[0].map(c => String(c).trim().toLowerCase());
      const col = (...names) => head.findIndex(h => names.includes(h));
      const c = { type: col('type'), sub: col('detail', 'sub-category', 'sub category', 'subcategory'), cat: col('category'), monthly: col('budget_monthly', 'monthly', 'monthly budget') };
      const monthCols = MONTHS.map((n, k) => col(n.toLowerCase(), MONTHS_LONG[k].toLowerCase()));
      if (c.type < 0 || (c.sub < 0 && c.cat < 0) || (c.monthly < 0 && monthCols.every(x => x < 0))) throw new Error('columns');
      const list = [], missed = [];
      table.slice(1).filter(r => r.some(x => String(x).trim())).forEach(r => {
        const name = String(r[c.sub] || r[c.cat] || '').trim().toLowerCase(), type = String(r[c.type]).trim().toLowerCase();
        const b = base.find(x => x.type.toLowerCase() === type && x.sub.toLowerCase() === name);
        if (!b) { missed.push(r[c.sub] || r[c.cat]); return; }
        MONTHS.forEach((_, k) => { const v = monthCols[k] >= 0 ? r[monthCols[k]] : r[c.monthly]; if (v !== undefined && String(v).trim() !== '') list.push({ id: b.id, month: k + 1, amount: money(v) }); });
      });
      edit(list);
      app.toast(`${new Set(list.map(x => x.id)).size} sub-categories filled in for ${year}${missed.length ? `. Not in your list: ${missed.join(', ')}` : ''}. Check them, then save.`, missed.length > 0);
    } catch (e) { app.toast(e.message === 'columns' ? 'That file needs columns for type, sub-category (detail) and budget_monthly or Jan to Dec.' : "Couldn't read that file. Use CSV or Excel.", true); }
  }
  async function setYearly(b, on) {
    const put = v => app.setBudgets(all => Object.fromEntries(Object.entries(all).map(([y, l]) => [y, l.map(x => (x.id === b.id ? { ...x, paidYearly: v } : x))])));
    put(on);
    try { const r = await callServer({ action: 'setPaidYearly', id: b.id, paidYearly: on }); if (!r?.success) throw new Error(); } catch { put(!on); app.toast('Not saved. Try again.', true); }
  }

  const fileInput = <input ref={file} type="file" hidden accept=".csv,.xls,.xlsx" onChange={e => { const f = e.target.files[0]; e.target.value = ''; if (f) importFile(f); }} />;
  const saveButton = extra => <button type="button" className={`btn ${extra}`} disabled={!changes.length || busy} onClick={save}>{busy ? 'Working…' : changes.length ? `Save ${changes.length} ${changes.length === 1 ? 'change' : 'changes'}` : 'Saved'}</button>;
  const undo = async () => { if (await app.confirm({ title: 'Undo unsaved changes?', text: `${changes.length} changed amounts in ${year} go back to what was last saved.`, yes: 'Undo them', red: true })) app.setBudgetEdits(all => ({ ...all, [year]: {} })); };
  const status = <div className="sm mut">{changes.length ? <>{changes.length} unsaved {changes.length === 1 ? 'change' : 'changes'}. <button type="button" className="lnk" onClick={undo}>Undo</button></> : savedAt ? `Last saved ${dayName(isoDay(new Date(savedAt)), true)}, ${new Date(savedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}` : ''}</div>;
  const name = MONTHS_LONG[i], gap = unplanned(i);
  const summary = (
    <section className="hero" style={phone ? null : { flex: '1 1 340px' }} aria-label="Not yet planned">
      <div className="b mut">{gap < 0 ? `Planned more than your income in ${name}` : `Not yet planned in ${name}`}</div>
      <div className="big" style={{ fontSize: phone ? 34 : 46 }} data-testid="unplanned">{inr(Math.abs(gap))}</div>
      <div className="md mut">{inr(total('Income', i))} income, less {inr(total('Expense', i))} spending, {inr(total('Savings', i))} savings and {inr(total('Payoff', i))} loans and insurance. Card bills aren't counted, because that spending is already in the other rows.</div>
    </section>
  );
  const pots = rows.filter(b => b.paidYearly);
  const potCard = pots.length > 0 && (
    <section className="card col"><h2>Paid once or twice a year</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '18px 36px' }}>{pots.map(b => {
        const upto = year < yearOf(thisMonth()) ? 12 : year > yearOf(thisMonth()) ? 0 : numOf(thisMonth());
        const aside = sum(b.months.slice(0, upto)), paid = sum(yearMonths(year).flatMap(app.txOf).filter(t => t.type === b.type && t.sub === b.sub), t => t.amount), all = sum(b.months);
        return <div key={b.id}><div className="row sb"><strong>{b.sub}</strong><span className="md">{inr(all)} a year</span></div><div style={{ margin: '8px 0 4px' }}><Bar pct={all ? aside / all * 100 : 0} color="var(--left)" /></div><div className="sm mut">{inr(aside)} set aside so far{paid ? `, ${inr(paid)} spent` : ''}. {paid > aside ? <span className="bad">{inr(paid - aside)} more than set aside</span> : `${inr(aside - paid)} available`}</div></div>;
      })}</div>
    </section>
  );
  if (!base.length) return <><header className="head"><h1>Budget</h1><YearPicker value={year} onChange={setYear} /></header><div className="card mut">{`Loading ${year} budgets…`}</div></>;

  if (phone) return (
    <>
      <header className="head"><h1>Budget</h1><MonthPicker value={monthKey(year, m)} onChange={v => { setYear(yearOf(v)); setM(numOf(v)); }} /></header>
      {summary}
      <div className="col tight"><span className="lab">When you change an amount</span><div className="chips"><Chip on={!onward} onClick={() => setOnward(false)}>Only {MONTHS[m - 1]}</Chip>{m < 12 && <Chip on={onward} onClick={() => setOnward(true)}>{MONTHS[m - 1]} to Dec</Chip>}</div></div>
      {TYPES.flatMap(type => app.groups[type].map(g => {
        const list = rows.filter(b => b.type === type && b.category === g.category);
        return <section className="card" key={type + g.category}>
          <div className="row sb"><h2><Dot color={app.colorOf(type, g.category)} />{g.category}{type !== 'Expense' && <span className="sm mut" style={{ fontWeight: 400 }}> {TYPE_LABEL[type]}</span>}</h2><strong>{inr(sum(list, b => b.months[i]))}</strong></div>
          {list.map(b => <div className="ent" key={b.id} style={{ minHeight: 62 }}><div className="grow"><div style={{ fontWeight: 600 }}>{b.sub}</div><div className="sm mut">{average(b) === null ? `${inr(sum(b.months))} a year` : `${before} average ${inr(average(b))}`}</div></div><MoneyCell className="in r b" style={{ width: 116, ...(b.months[i] !== b.saved[i] && { background: 'var(--draft)' }) }} aria-label={`${b.sub}, ${name} budget`} value={b.months[i]} onCommit={v => fill(b.id, m, onward ? 12 : m, v)} /></div>)}
        </section>;
      }))}
      {potCard}
      {changes.length > 0 && <div style={{ position: 'sticky', bottom: 78, zIndex: 5 }}>{saveButton('wide')}</div>}{status}
      <div className="row wrap"><button type="button" className="btn alt" disabled={busy} onClick={copyLastYear}>Copy from {before}</button><button type="button" className="btn alt" onClick={() => file.current.click()}>Import file</button></div>{fileInput}
    </>
  );

  return (
    <>
      <header className="head">
        <h1>Budget</h1>
        <div className="row wrap" style={{ gap: 10 }}><YearPicker value={year} onChange={y => { setYear(y); setPick(null); }} /><button type="button" className="btn alt" disabled={busy} onClick={copyLastYear}>Copy from {before}</button><button type="button" className="btn alt" onClick={() => file.current.click()}>Import file</button>{saveButton('')}{fileInput}</div>
      </header>
      <div className="row wrap" style={{ gap: 20, alignItems: 'stretch' }}>
        {summary}
        <FillPanel key={pick ? `${pick.id}-${pick.m}` : 'none'} row={at} m={pick?.m} onApply={(from, to, v) => fill(at.id, from, to, v)} onYearly={on => setYearly(at, on)} />
      </div>
      {status}
      <section className="card flat scroll">
        <table className="t bt" style={{ minWidth: 1000 }}>
          <thead><tr><th scope="col">Sub-category</th><th scope="col" className="r nw">{before} avg</th>{MONTHS.map((n, k) => <th scope="col" key={n} className="r" style={k === i ? { color: 'var(--ink)', fontWeight: 800 } : null}>{n}</th>)}<th scope="col" className="r">Year</th></tr></thead>
          {TYPES.map(type => {
            const list = app.groups[type].flatMap(g => rows.filter(b => b.type === type && b.category === g.category));
            return list.length > 0 && <tbody key={type}>
              <tr className="sec"><th scope="rowgroup">{TYPE_LABEL[type]}</th><td />{MONTHS.map((n, k) => <td key={n} className="r" style={{ paddingRight: 9 }}>{num(total(type, k))}</td>)}<td className="r">{num(sum(MONTHS.map((_, k) => total(type, k))))}</td></tr>
              {list.map(b => <tr key={b.id}><th scope="row" className="nw" title={b.category} style={{ fontWeight: 600 }}><Dot color={app.colorOf(type, b.category)} />{b.sub}{b.paidYearly && <span className="sm mut" style={{ fontWeight: 400 }}> yearly</span>}{isCardBill(b) && <span className="sm mut" style={{ fontWeight: 400 }}> not counted</span>}</th><td className="r mut">{average(b) === null ? '' : num(average(b))}</td>
                {b.months.map((v, k) => <td key={k}><MoneyCell aria-label={`${b.sub}, ${MONTHS_LONG[k]}`} className={v !== b.saved[k] ? 'ch' : ''} value={v} onPick={() => setPick({ id: b.id, m: k + 1 })} onCommit={x => edit([{ id: b.id, month: k + 1, amount: x }])} /></td>)}
                <td className="r b">{num(sum(b.months))}</td></tr>)}
            </tbody>;
          })}
          <tfoot><tr><th scope="row">Not planned</th><td />{MONTHS.map((n, k) => <td key={n} className={`r ${unplanned(k) < 0 ? 'bad' : 'ok'}`} style={{ paddingRight: 9 }}>{num(unplanned(k))}</td>)}<td className="r">{num(sum(MONTHS.map((_, k) => unplanned(k))))}</td></tr></tfoot>
        </table>
      </section>
      {potCard}
    </>
  );
}

function FillPanel({ row, m, onApply, onYearly }) {
  const [text, setText] = useState(row ? String(row.months[m - 1]) : '');
  const [span, setSpan] = useState('rest');
  if (!row) return <section className="card col" style={{ flex: '0 1 405px' }}><h2>Change several months</h2><p className="mut">Click any amount in the table. You can then set it for the rest of the year here.</p></section>;
  const name = MONTHS_LONG[m - 1], to = { rest: [m, 12], one: [m, m], all: [1, 12] }[span];
  return (
    <form className="card col" style={{ flex: '0 1 405px' }} onSubmit={e => { e.preventDefault(); onApply(...to, money(text)); }}>
      <h2>{row.sub} from {name}</h2>
      <div className="row" style={{ alignItems: 'flex-end' }}><div className="grow"><Field label="Monthly budget"><input className="in" inputMode="decimal" value={text} onChange={e => setText(cleanAmount(e.target.value))} /></Field></div><button className="btn" disabled={text === ''}>Apply</button></div>
      <div className="chips">{m < 12 && <Chip on={span === 'rest'} onClick={() => setSpan('rest')}>{name} to December</Chip>}<Chip on={span === 'one' || (m === 12 && span === 'rest')} onClick={() => setSpan('one')}>Only {name}</Chip><Chip on={span === 'all'} onClick={() => setSpan('all')}>Whole year</Chip></div>
      {row.type === 'Expense' && <label className="row md"><input type="checkbox" checked={row.paidYearly} onChange={e => onYearly(e.target.checked)} />Paid once or twice a year, so set money aside monthly</label>}
    </form>
  );
}
