/* Transactions: search, filter, edit and export. */
function TransactionsPage() {
  const app = useApp();
  const { month, phone, target } = app;
  const [types, setTypes] = useState(() => new Set(target?.types || []));
  const [subs, setSubs] = useState(() => new Set(target?.subs || []));
  const [text, setText] = useState('');
  const [range, setRange] = useState(target?.range || null); // { from, to }, or null for one month
  const [choosing, setChoosing] = useState(false);
  const [editing, setEditing] = useState(null);

  const needed = useMemo(() => {
    if (!range) return [month];
    if (!range.from || !range.to || range.from > range.to) return [];
    const list = []; // at most three years at a time
    for (let m = range.from.slice(0, 7); m <= range.to.slice(0, 7) && list.length < 36; m = addMonths(m, 1)) list.push(m);
    return list;
  }, [range, month]);
  useEffect(() => { app.loadMonths(needed); }, [needed, app.attempt]);
  useEffect(() => setEditing(null), [month, range]);

  const inTime = needed.flatMap(app.txOf).filter(t => !range || (t.date >= range.from && t.date <= range.to));
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = t => {
    const hay = `${t.sub} ${t.category} ${t.notes} ${TYPE_LABEL[t.type]} ${t.amount} ${dayName(t.date, true)}`.toLowerCase();
    return words.every(w => hay.includes(w.replace(/[₹,]/g, '')));
  };
  const list = inTime.filter(t => (!types.size || types.has(t.type)) && (!subs.size || subs.has(subKey(t.type, t.sub))) && matches(t))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const loading = !app.ready(needed);
  const bills = sum(list.filter(isCardBill), t => t.amount);

  const toggle = (set, apply, v) => { const next = new Set(set); next.has(v) ? next.delete(v) : next.add(v); apply(next); };
  const useRange = () => setRange(range ? null : { from: `${month}-01`, to: `${month}-${pad(daysIn(month))}` });
  const filtered = types.size || subs.size || words.length;
  const reset = () => { setTypes(new Set()); setSubs(new Set()); setText(''); };
  function exportCsv() {
    downloadCsv(`entries-${range ? `${range.from}-to-${range.to}` : month}.csv`, [['Date', 'Type', 'Category', 'Sub-category', 'Amount', 'Note'], ...list.map(t => [t.date, t.type, t.category, t.sub, t.amount, t.notes])]);
  }
  const byDay = {};
  list.forEach(t => (byDay[t.date] = byDay[t.date] || []).push(t));
  const dayLabel = d => (d === today() ? 'Today' : d === addDays(today(), -1) ? 'Yesterday' : dayName(d, !!range));
  const names = { Expense: 'Spent', Income: 'Income', Savings: 'Saved', Payoff: 'Loans, insurance' };

  const rangePicker = range && (
    <div className="row wrap"><Field label="From"><input className="in" type="date" value={range.from} onChange={e => setRange({ ...range, from: e.target.value })} /></Field><Field label="To"><input className="in" type="date" value={range.to} onChange={e => setRange({ ...range, to: e.target.value })} /></Field></div>
  );
  return (
    <>
      <header className="head">
        <h1>Transactions</h1>
        <div className="row wrap" style={{ gap: 8 }}>
          {!range && <MonthPicker value={month} onChange={app.setMonth} />}
          <button type="button" className="btn alt" onClick={useRange}>{range ? 'Show one month' : 'Date range'}</button>
          <button type="button" className="btn alt only-desk" onClick={() => app.go('import')}>Import Excel or PDF</button>
          <button type="button" className="btn alt" disabled={!list.length} onClick={exportCsv}>Export</button>
        </div>
      </header>
      {rangePicker}
      <div className="row wrap" style={{ gap: 10 }}>
        <label style={{ position: 'relative', flex: '1 1 260px' }}><span className="vh">Search</span><span className="mut" style={{ position: 'absolute', left: 14, top: 13 }}><Icon name="search" size={18} /></span><input className="in" style={{ paddingLeft: 42 }} type="search" placeholder="Search notes, categories or amounts" value={text} onChange={e => setText(e.target.value)} /></label>
        <div className="chips one" role="group" aria-label="Type">
          <Chip on={!types.size} onClick={() => setTypes(new Set())}>All</Chip>
          {TYPES.map(t => <Chip key={t} on={types.has(t)} onClick={() => toggle(types, setTypes, t)}>{TYPE_LABEL[t]}</Chip>)}
          <button type="button" className="btn alt" style={{ flex: 'none' }} onClick={() => setChoosing(true)}>{subs.size ? `${subs.size} ${subs.size === 1 ? 'sub-category' : 'sub-categories'}` : 'All categories'}</button>
          {filtered ? <button type="button" className="lnk md" style={{ flex: 'none' }} onClick={reset}>Clear filters</button> : null}
        </div>
      </div>
      <div className="row wrap" style={{ gap: '10px 40px', alignItems: 'flex-start' }} aria-label="Totals">
        {TYPES.filter(t => list.some(x => x.type === t)).map(t => {
          const n = list.filter(x => x.type === t).length;
          return <div key={t}><div className="md mut">{names[t]}</div><strong style={{ fontSize: 20 }} data-testid={`total-${t}`}>{inr(typeTotal(list, t))}</strong><div className="sm mut">{n} {n === 1 ? 'entry' : 'entries'}{t === 'Payoff' && bills ? `, and ${inr(bills)} card bills not counted` : ''}</div></div>;
        })}
        <div><div className="md mut">Entries shown</div><strong style={{ fontSize: 20 }} data-testid="count">{list.length}</strong></div>
      </div>
      {loading ? <div className="card mut">Loading entries…</div> : !list.length ? (
        <div className="card">{range && !needed.length ? 'Choose a start date that is before the end date.' : filtered ? <>No entries match. <button type="button" className="lnk" onClick={reset}>Clear filters</button></> : 'No entries yet for these dates.'}</div>
      ) : phone ? Object.keys(byDay).map(d => (
        <section className="card" key={d} style={{ paddingBottom: 4 }}>
          <div className="row sb md mut b"><span>{dayLabel(d)}</span><span>{sum(byDay[d].filter(t => t.type === 'Expense'), t => t.amount) ? inr(sum(byDay[d].filter(t => t.type === 'Expense'), t => t.amount)) : ''}</span></div>
          {byDay[d].map(t => <EntryRow key={t.id} entry={t} onEdit={setEditing} />)}
        </section>
      )) : (
        <div className="two">
          <section className="card flat scroll">
            <table className="t">
              <thead><tr><th>Date</th><th>Sub-category</th><th>Category</th><th>Note</th><th className="r">Amount</th><th><span className="vh">Edit or delete</span></th></tr></thead>
              <tbody>{list.map(t => (
                <tr key={t.id} className={editing?.id === t.id ? 'on' : ''}>
                  <td className="nw">{dayName(t.date, !!range)}</td><td className="nw" style={{ fontWeight: 600 }}><Dot color={app.colorOf(t.type, t.category)} />{t.sub}</td><td className="mut nw">{t.type === 'Expense' ? t.category : TYPE_LABEL[t.type]}</td><td style={{ overflowWrap: 'anywhere' }}>{t.notes}</td><td className="r b nw">{inrExact(t.amount)}</td>
                  <td style={{ width: 92, padding: 0 }}><div className="row" style={{ gap: 0 }}><IconButton name="edit" size={17} label={`Edit ${t.sub}, ${inrExact(t.amount)}`} onClick={() => setEditing(t)} /><IconButton name="bin" size={17} label={`Delete ${t.sub}, ${inrExact(t.amount)}`} onClick={async () => { if (await app.deleteEntry(t) && editing?.id === t.id) setEditing(null); }} /></div></td>
                </tr>
              ))}</tbody>
            </table>
          </section>
          {editing && <section className="card aside" style={{ position: 'sticky', top: 20, gap: 12 }} aria-label="Edit entry"><div className="row sb"><h2>Edit entry</h2><IconButton name="x" label="Close" onClick={() => setEditing(null)} /></div><EditEntry entry={editing} onDone={() => setEditing(null)} /></section>}
        </div>
      )}
      {phone && editing && <Dialog title="Edit entry" onClose={() => setEditing(null)}><EditEntry entry={editing} onDone={() => setEditing(null)} /></Dialog>}
      {choosing && <CategoryFilter types={types} subs={subs} onChange={setSubs} onClose={() => setChoosing(false)} />}
    </>
  );
}

function CategoryFilter({ types, subs, onChange, onClose }) {
  const { groups, colorOf } = useApp();
  const flip = (keys, on) => { const next = new Set(subs); keys.forEach(k => (on ? next.add(k) : next.delete(k))); onChange(next); };
  return (
    <Dialog title="Categories" onClose={onClose}>
      {TYPES.filter(t => !types.size || types.has(t)).map(type => (
        <div key={type} className="col tight">
          <h3>{TYPE_LABEL[type]}</h3>
          {groups[type].map(g => {
            const keys = g.subs.map(s => subKey(type, s)), all = keys.every(k => subs.has(k));
            return (
              <div key={g.category}>
                <label className="row" style={{ minHeight: 40, fontWeight: 600 }}><input type="checkbox" checked={all} onChange={e => flip(keys, e.target.checked)} /><span><Dot color={colorOf(type, g.category)} />{g.category}</span></label>
                {(g.subs.length > 1 || g.subs[0] !== g.category) && g.subs.map(s => <label className="row" key={s} style={{ minHeight: 36, paddingLeft: 32 }}><input type="checkbox" checked={subs.has(subKey(type, s))} onChange={e => flip([subKey(type, s)], e.target.checked)} />{s}</label>)}
              </div>
            );
          })}
        </div>
      ))}
      <div className="row" style={{ justifyContent: 'flex-end', position: 'sticky', bottom: -20, background: 'var(--card)', padding: '10px 0' }}><button type="button" className="btn alt" onClick={() => onChange(new Set())}>Show all</button><button type="button" className="btn" onClick={onClose}>Done</button></div>
    </Dialog>
  );
}
