/* Home: what's left to spend, the entry grid (desktop), limits and the calendar. */
const draftKeyOf = (month, type) => `expenseManager_draft_${month}_${type}`;
const emptyDraft = () => ({ grid: {}, notesGrid: {}, cellIds: {}, savedAt: null });

function LeftToSpend({ month }) {
  const app = useApp();
  const budgets = app.budgetsFor(yearOf(month));
  const ready = app.ready(homeMonths(month, budgets)) && budgets.length > 0;
  const plan = monthPlan(month, budgets, app.txOf);
  const now = month === thisMonth();
  const kept = now ? fixedCosts(month, budgets, app.txOf).filter(f => f.type === 'Expense') : [];
  const keptSum = sum(kept, f => f.planned);
  const left = plan.limit - plan.spent - keptSum;
  const days = now ? daysIn(month) - Number(today().slice(8)) + 1 : 0;
  const name = MONTHS_LONG[numOf(month) - 1];
  const keptNames = kept.length > 2 ? `${kept.length} fixed costs` : kept.map(k => k.sub).join(' and ');
  const stat = (type, label) => {
    const total = typeTotal(app.txOf(month), type), plannedSum = typeBudget(budgets, type, numOf(month) - 1);
    const text = plannedSum ? `${Math.round(total / plannedSum * 100)}% of ${inr(plannedSum)}` : 'No budget set';
    return (
      <button type="button" className="stat" onClick={() => app.go('transactions', { types: [type], month })}>
        <span className="md b">{label}</span><strong>{inr(total)}</strong><span className="sm mut">{text}</span>
      </button>
    );
  };
  return (
    <section className="hero row wrap sb" style={{ gap: '18px 44px' }} aria-label="Left to spend">
      <div style={{ flex: '1 1 320px', minWidth: 0 }}>
        {!ready ? <div style={{ minHeight: 110 }}><div className="b mut">Left to spend in {name}</div><div className="big">…</div></div> : plan.limit === 0 ? (
          <div><div className="b mut">No budget set for {name}</div><div className="big">{inr(plan.spent)}</div><div>spent so far. <button type="button" className="lnk" style={{ color: 'inherit' }} onClick={() => app.go('budget')}>Set a budget</button></div></div>
        ) : (
          <div>
            <div className="b mut">{left < 0 ? `Over budget in ${name} by` : `Left ${now ? 'to spend ' : ''}in ${name}`}</div>
            <div className="row wrap" style={{ gap: '0 18px', alignItems: 'baseline' }}>
              <span className="big" data-testid="left">{inr(Math.abs(left))}</span>
              {now && left > 0 && <span className="b">About {inr(left / days)} a day for {days} {days === 1 ? 'day' : 'days'}</span>}
            </div>
            <div style={{ margin: '12px 0 8px' }}><Bar pct={(plan.spent + keptSum) / plan.limit * 100} color="var(--hero-bar)" height={10} /></div>
            <div className="row wrap sb md mut" style={{ gap: '2px 20px' }}>
              <button type="button" onClick={() => app.go('transactions', { types: ['Expense'], month })}>{inr(plan.spent)} spent of {inr(plan.limit)} ({Math.round(plan.spent / plan.limit * 100)}%)</button>
              {keptSum > 0 && <span>{inr(keptSum)} kept for {keptNames}</span>}
            </div>
            {plan.allSpent > plan.spent && <div className="sm mut">{inr(plan.allSpent - plan.spent)} more came from money set aside for yearly costs</div>}
          </div>
        )}
      </div>
      <div className="stats">
        {stat('Income', 'Income')}{stat('Savings', 'Savings')}{stat('Payoff', 'Loans, insurance')}
      </div>
    </section>
  );
}

// The months Home needs: this one, two before it, and the year so far when something is paid yearly
function homeMonths(month, budgets) {
  const list = [month, addMonths(month, -1), addMonths(month, -2)];
  if (budgets.some(b => b.paidYearly)) list.push(...yearMonths(yearOf(month)).slice(0, numOf(month) - 1));
  return [...new Set(list)];
}

function Limits({ month }) {
  const app = useApp();
  const plan = monthPlan(month, app.budgetsFor(yearOf(month)), app.txOf);
  const byCategory = {};
  plan.lines.forEach(l => {
    const c = byCategory[l.category] || (byCategory[l.category] = { category: l.category, limit: 0, spent: 0 });
    if (!l.paidYearly) c.limit += l.limit;
    c.spent += l.counted;
  });
  const list = Object.values(byCategory).filter(c => c.limit || c.spent)
    .map(c => ({ ...c, pct: c.limit ? c.spent / c.limit * 100 : 999 })).sort((a, b) => b.pct - a.pct).slice(0, 5);
  if (!list.length) return null;
  return (
    <section className="card col" aria-label="Closest to the limit">
      <h2>Closest to the limit</h2>
      {list.map(c => {
        const left = c.limit - c.spent, tone = left < 0 ? 'bad' : c.pct >= 90 ? 'warn' : 'ok';
        return (
          <button type="button" key={c.category} onClick={() => app.go('transactions', { types: ['Expense'], month, subs: app.subsOf('Expense', c.category) })}>
            <div className="row sb" style={{ marginBottom: 6 }}><span style={{ fontWeight: 600 }}><Dot color={app.colorOf('Expense', c.category)} />{c.category}</span><strong className={`md ${tone}`}>{inr(Math.abs(left))} {left < 0 ? 'over' : 'left'}</strong></div>
            <Bar pct={c.pct} color={`var(--${tone})`} />
            <div className="sm mut" style={{ marginTop: 4 }}>{c.limit ? `${inr(c.spent)} of ${inr(c.limit)}` : 'No budget set'}</div>
          </button>
        );
      })}
    </section>
  );
}

function Calendar({ month }) {
  const app = useApp();
  const txs = app.txOf(month);
  const lastDay = txs.length ? txs.map(t => t.date).sort().pop() : null;
  const [picked, setPicked] = useState(null);
  const [editing, setEditing] = useState(null);
  useEffect(() => setPicked(null), [month]);
  const day = picked || lastDay;
  const byDay = {};
  txs.forEach(t => (byDay[t.date] = byDay[t.date] || []).push(t));
  const blank = (new Date(yearOf(month), numOf(month) - 1, 1).getDay() + 6) % 7;
  const list = (day && byDay[day]) || [];
  return (
    <section className="card col" aria-label="Spending by day">
      <h2>Spending by day</h2>
      <div className="cal">
        {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(d => <span className="h" key={d}>{d}</span>)}
        {Array.from({ length: blank }, (_, i) => <span key={`b${i}`} />)}
        {Array.from({ length: daysIn(month) }, (_, i) => {
          const date = `${month}-${pad(i + 1)}`, items = byDay[date] || [], spent = sum(items.filter(t => t.type === 'Expense'), t => t.amount);
          const other = TYPES.slice(1).filter(type => items.some(t => t.type === type));
          return (
            <button type="button" key={date} aria-pressed={date === day} aria-label={`${dayName(date)}, ${spent ? `${inr(spent)} spent` : 'nothing spent'}`}
              className={`${spent ? 'has' : ''}${date === today() ? ' now' : ''}${date === day ? ' on' : ''}`} onClick={() => setPicked(date)}>
              {i + 1}<small>{spent ? short(spent) : ''}</small><em>{other.map(type => <i key={type} style={{ background: TYPE_COLOR[type] }} />)}</em>
            </button>
          );
        })}
      </div>
      <div className="row wrap sm mut" style={{ gap: '4px 14px' }}>{TYPES.slice(1).map(t => <span className="key" key={t}><i style={{ background: TYPE_COLOR[t], width: 8, height: 8, borderRadius: 4 }} />{TYPE_LABEL[t]}</span>)}</div>
      {day && <div><div className="row sb"><h3>{dayName(day)}</h3><span className="sm mut">{list.length} {list.length === 1 ? 'entry' : 'entries'}</span></div>{list.map(t => <EntryRow key={t.id} entry={t} onEdit={setEditing} />)}</div>}
      {editing && <Dialog title="Edit entry" onClose={() => setEditing(null)}><EditEntry entry={editing} onDone={() => setEditing(null)} /></Dialog>}
    </section>
  );
}

/* ── Entry grid ── */
// A cell is a draft (yellow input), a saved amount (button) or empty (input). Rows are memoised so typing stays quick.
const GridRow = React.memo(function GridRow({ r, sub, inner, first, category, color, days, values, notes, saved, total, adding, act, text, tone, pct, hint }) {
  return (
    <tr>
      <th scope="row" title={`${category}: ${sub}${hint ? `. ${hint}` : ''}`}>
        <div className="row sb" style={{ gap: 6 }}>
          <button type="button" tabIndex={-1} className="cut sub" onClick={() => act.show(sub)}>{inner ? <span className="inn" /> : <Dot color={color} />}{sub}</button>
          {text && <span className={`lim nw ${tone}`}>{text}</span>}
        </div>
        {first && <small className="cut">{category}</small>}
        {text && <div className="limbar"><Bar pct={pct} color={`var(--${tone === 'mut' ? 'ok' : tone})`} height={3} /></div>}
      </th>
      {days.map((d, c) => {
        const value = values?.[d.d] || '', note = notes?.[d.d] || '', items = saved?.[d.d];
        const typing = value !== '' || !items || adding === d.d;
        const label = `${sub}, ${d.label}`;
        const cls = `cell${value !== '' ? ' dr' : d.today ? ' td' : d.weekend ? ' we' : ''}`;
        return (
          <td key={d.d} className={cls}>
            {typing ? (
              <input data-cell={`${r}-${c}`} aria-label={`${label}, new amount`} inputMode="decimal" autoComplete="off" value={value}
                onChange={e => act.type(sub, d.d, e.target.value)} onBlur={() => act.leave(sub, d.d)} onPaste={e => act.paste(e, r, c)} />
            ) : (
              <button type="button" className="saved" data-cell={`${r}-${c}`} aria-label={`${label}, ${inrExact(sum(items, t => t.amount))} saved`} onClick={e => act.open(e, sub, d.d)}
                onKeyDown={e => { if (/^[0-9=]$/.test(e.key)) { e.preventDefault(); act.start(sub, d.d, e.key, r, c); } }} onPaste={e => act.paste(e, r, c)}>
                {num(sum(items, t => t.amount), 2)}
              </button>
            )}
            {typing && items && <span className="plus">+{short(sum(items, t => t.amount))}</span>}
            {(note || items?.some(t => t.notes)) && <span className="nd" />}
            <button type="button" tabIndex={-1} className="nb" aria-label={`Note for ${label}`} title={note || items?.map(t => t.notes).filter(Boolean).join(', ') || 'Add a note'} onClick={e => (items && value === '' ? act.open(e, sub, d.d) : act.note(e, sub, d.d))}><Icon name="note" size={14} /></button>
          </td>
        );
      })}
      <td className="tot r b">{total ? num(total) : ''}</td>
    </tr>
  );
});

// A category with several sub-categories: its totals, and a button that folds its rows away
function GroupHead({ category, color, days, folded, onFold, dayTotals, total, budget }) {
  return (
    <tr className="sec">
      <th scope="rowgroup" title={budget ? `${category}. ${budget.hint}` : category}>
        <button type="button" className="row sb fold" aria-expanded={!folded} onClick={onFold}>
          <span className="cut"><Dot color={color} />{category} <i aria-hidden="true">{folded ? '\u25B8' : '\u25BE'}</i></span>
          {budget && <span className={`lim nw ${budget.tone}`}>{budget.text}</span>}
        </button>
      </th>
      {days.map((d, i) => <td key={d.d} className="r">{dayTotals[i] ? num(dayTotals[i]) : ''}</td>)}
      <td className="tot r">{total ? num(total) : ''}</td>
    </tr>
  );
}

// How often each spending sub-category was entered in the last six full months, to put the busiest categories first.
// Worked out once a month and kept on the device, so rows don't move about while you work.
function useEntryCounts() {
  const app = useApp();
  const now = thisMonth(), months = useMemo(() => [1, 2, 3, 4, 5, 6].map(n => addMonths(now, -n)), [now]);
  const [kept, setKept] = useState(() => store.get(COUNTS_KEY, null));
  const fresh = kept?.month === now, ready = app.ready(months);
  useEffect(() => { if (!fresh) app.loadMonths(months); }, [fresh, months, app.attempt]);
  useEffect(() => {
    if (fresh || !ready) return;
    const counts = {};
    months.flatMap(app.txOf).forEach(t => { if (t.type === 'Expense') counts[t.sub] = (counts[t.sub] || 0) + 1; });
    const next = { month: now, counts };
    store.set(COUNTS_KEY, next); setKept(next);
  }, [fresh, ready]);
  return kept?.counts || NO_COUNTS;
}
const NO_COUNTS = {};

function EntryGrid({ month }) {
  const app = useApp();
  const [type, setType] = useState('Expense');
  const last = daysIn(month), nowDay = month === thisMonth() ? Number(today().slice(8)) : 0;
  const week = () => { const to = Math.max(7, nowDay || 7); return { from: to - 6, to }; };
  const [range, setRange] = useState(week);
  const [draft, setDraftState] = useState(emptyDraft);
  const draftRef = useRef(draft);
  const [adding, setAdding] = useState(null); // { sub, d }: typing another amount on a day that already has one
  const [pop, setPop] = useState(null);       // { kind: 'note' | 'saved', sub, d, x, y }
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const counts = useEntryCounts();
  const [folded, setFolded] = useState(() => store.get(FOLDED_KEY, {})); // { category: true }
  const box = useRef(null);
  const key = draftKeyOf(month, type);

  const show = d => { draftRef.current = d; setDraftState(d); };
  useEffect(() => { show({ ...emptyDraft(), ...store.get(key, {}) }); setAdding(null); setPop(null); }, [key]);
  useEffect(() => setRange(week()), [month]);

  // Kept on the device at every edit, so switching tabs, a failed save or an expired sign-in loses nothing
  const setDraft = d => {
    const filled = [d.grid, d.notesGrid].some(rows => Object.values(rows).some(cells => Object.values(cells).some(Boolean)));
    const next = filled ? { ...d, savedAt: new Date().toISOString() } : emptyDraft();
    if (filled) store.set(key, next); else store.drop(key);
    show(next);
  };
  const put = (rows, sub, d, v) => ({ ...rows, [sub]: { ...rows[sub], [d]: v } });

  const txs = app.txOf(month);
  const rows = useMemo(() => {
    const list = app.groups[type].flatMap(g => g.subs.map((sub, i) => ({ sub, category: g.category, first: i === 0 && g.subs[0] !== g.category })));
    const known = new Set(list.map(l => l.sub));
    const extra = [...txs.filter(t => t.type === type).map(t => t.sub), ...Object.keys(draft.grid).filter(s => Object.values(draft.grid[s]).some(Boolean))].filter(s => !known.has(s));
    const all = [...list, ...[...new Set(extra)].map(sub => ({ sub, category: 'Not in your list', first: false }))];
    if (type !== 'Expense') return all;
    const uses = r => counts[r.sub] || 0;
    const byCategory = [...new Set(all.map(r => r.category))].map(c => all.filter(r => r.category === c).sort((a, b) => uses(b) - uses(a)));
    const last = g => (g[0].category === 'Not in your list' ? 1 : 0);
    byCategory.sort((a, b) => last(a) - last(b) || sum(b, uses) - sum(a, uses));
    return byCategory.flatMap(g => g.map((r, i) => (g.length > 1 ? { ...r, first: false, group: g, head: i === 0 } : { ...r, first: r.sub !== r.category })));
  }, [app.groups, type, txs, draft.grid, counts]);
  const held = useRef(new Set());
  useEffect(() => { held.current.clear(); }, [key]);
  const inView = row => {
    if (!row.group || !folded[row.category]) return true;
    if (Object.values(draft.grid[row.sub] || {}).some(Boolean)) held.current.add(row.sub); // unsaved amounts stay in view, also while you retype or save them
    return held.current.has(row.sub);
  };
  const fold = (list, on) => {
    held.current.clear();
    setFolded(f => { const next = { ...f }; list.forEach(c => { if (on) next[c] = true; else delete next[c]; }); store.set(FOLDED_KEY, next); return next; });
  };
  const heads = rows.filter(r => r.head).map(r => r.category), allFolded = heads.length > 0 && heads.every(c => folded[c]);
  const saved = useMemo(() => {
    const map = {};
    txs.filter(t => t.type === type).forEach(t => { const d = Number(t.date.slice(8)); ((map[t.sub] = map[t.sub] || {})[d] = map[t.sub][d] || []).push(t); });
    return map;
  }, [txs, type]);
  const days = useMemo(() => Array.from({ length: Math.max(0, range.to - range.from + 1) }, (_, i) => {
    const d = range.from + i, w = new Date(yearOf(month), numOf(month) - 1, d).getDay();
    return { d, weekend: w === 0 || w === 6, today: d === nowDay, label: dayName(`${month}-${pad(d)}`) };
  }), [month, range.from, range.to, nowDay]);

  const cells = Object.entries(draft.grid).flatMap(([sub, r]) => Object.entries(r).filter(([, v]) => money(v) > 0 && !v.startsWith('=')).map(([d, v]) => ({ sub, d: Number(d), amount: money(v) })));
  const draftSum = sum(cells, c => c.amount);
  const hidden = cells.filter(c => c.d < range.from || c.d > range.to).length;
  const savedOn = (sub, d) => sum(saved[sub]?.[d] || [], t => t.amount);
  const dayTotal = d => sum(rows, r => savedOn(r.sub, d)) + sum(cells.filter(c => c.d === d), c => c.amount);
  // What's left of the budget, beside the sub-category. Amounts still waiting to be saved count too.
  const budgets = app.budgetsFor(yearOf(month)), planLines = type === 'Expense' ? monthPlan(month, budgets, app.txOf).lines : [];
  const budgetOf = sub => {
    const b = budgets.find(x => x.type === type && x.sub === sub), used = rowTotal(sub);
    if (!b || !countable({ type, sub })) return null;
    const limit = b.paidYearly && type === 'Expense' ? planLines.find(l => l.sub === sub).limit : b.months[numOf(month) - 1];
    if (!limit && !(b.paidYearly && used)) return used && (type === 'Expense' || type === 'Payoff') ? { text: 'No budget', tone: 'mut', pct: 0 } : null;
    return budgetText(limit, used, b.paidYearly);
  };
  const budgetText = (limit, used, aside) => {
    const gap = Math.round(limit - used), pct = used / limit * 100, hint = `${inr(used)} of ${inr(limit)}${aside ? ' set aside' : ''}`, amounts = { limit, used };
    if (type === 'Income' || type === 'Savings') return { text: gap > 0 ? `${num(gap)} to go` : 'Reached', tone: gap > 0 ? 'mut' : 'ok', pct, hint, ...amounts };
    if (gap === 0) return { text: 'On budget', tone: 'mut', pct, hint, ...amounts }; // rent and other fixed costs, paid in full
    return { text: gap < 0 ? `${num(-gap)} over` : `${num(gap)} left`, tone: gap < 0 ? 'bad' : pct >= 90 ? 'warn' : 'mut', pct, hint, ...amounts };
  };
  const groupBudget = group => {
    const parts = group.map(x => budgetOf(x.sub)), limit = sum(parts, b => b?.limit || 0);
    return limit ? budgetText(limit, sum(group, x => rowTotal(x.sub))) : null;
  };
  const rowTotal = sub => sum(Object.values(saved[sub] || {}).flat(), t => t.amount) + sum(cells.filter(c => c.sub === sub), c => c.amount);

  const focus = (r, c) => setTimeout(() => { const el = box.current?.querySelector(`[data-cell="${r}-${c}"]`); if (el) { el.focus(); el.select?.(); } }, 0);
  const place = (e, kind, sub, d) => {
    const b = e.currentTarget.getBoundingClientRect();
    setPop({ kind, sub, d, x: Math.max(8, Math.min(b.left, innerWidth - 296)), y: Math.min(b.bottom + 4, innerHeight - 260) });
  };
  const finish = (sub, d) => { // "=100+50" becomes 150 when you leave the cell
    const v = draftRef.current.grid[sub]?.[d];
    if (!v?.startsWith('=')) return;
    const n = evalSum(v);
    if (n) setDraft({ ...draftRef.current, grid: put(draftRef.current.grid, sub, d, n) });
    else if (v.length > 1) app.toast(`Couldn't work out "${v}" for ${sub}. Use numbers with + - * /`, true);
  };
  const latest = useRef({});
  latest.current = {
    type(sub, d, v) {
      const D = draftRef.current, ids = { ...D.cellIds, [sub]: { ...D.cellIds[sub] } };
      delete ids[sub][d]; // an edited cell is a new entry, so it must not reuse the id of an earlier attempt
      const clean = v.trimStart().startsWith('=') ? v.trimStart().replace(/[^=0-9\s+\-*/().]/g, '') : v.replace(/[^0-9.]/g, '');
      setDraft({ ...D, grid: put(D.grid, sub, d, clean), cellIds: ids });
      if (saved[sub]?.[d]) setAdding({ sub, d });
    },
    start(sub, d, v, r, c) { // the first digit replaces the saved amount with an input, and typing carries on in it
      ReactDOM.flushSync(() => latest.current.type(sub, d, v));
      const el = box.current?.querySelector(`[data-cell="${r}-${c}"]`);
      if (el) { el.focus(); el.setSelectionRange(v.length, v.length); }
    },
    leave(sub, d) { finish(sub, d); setAdding(a => (a && a.sub === sub && a.d === d ? null : a)); },
    open(e, sub, d) { place(e, 'saved', sub, d); },
    note(e, sub, d) { place(e, 'note', sub, d); },
    focus,
    show(sub) { app.go('transactions', { types: [type], month, subs: [subKey(type, sub)] }); },
    paste(e, r, c) { // a block copied from Excel fills the cells from here
      const text = e.clipboardData.getData('text');
      if (!/[\t\n]/.test(text.trim())) return;
      e.preventDefault();
      const D = draftRef.current, grid = { ...D.grid }, ids = { ...D.cellIds };
      let n = 0, skipped = 0;
      text.replace(/\r/g, '').replace(/\n$/, '').split('\n').forEach((line, i) => line.split('\t').forEach((v, j) => {
        if (!v.trim()) return;
        const row = rows[r + i], day = days[c + j], amount = money(v);
        if (!row || !day || !amount) { skipped++; return; }
        grid[row.sub] = { ...grid[row.sub], [day.d]: String(amount) };
        ids[row.sub] = { ...ids[row.sub] }; delete ids[row.sub][day.d];
        n++;
      }));
      setDraft({ ...D, grid, cellIds: ids });
      app.toast(`${n} ${n === 1 ? 'amount' : 'amounts'} pasted${skipped ? `, ${skipped} skipped because they weren't amounts or didn't fit` : ''}. Check and save.`, !n);
    },
  };
  const act = useMemo(() => Object.fromEntries(['type', 'start', 'leave', 'open', 'note', 'paste', 'focus', 'show'].map(k => [k, (...a) => latest.current[k](...a)])), []);

  function keys(e) {
    const at = e.target.dataset?.cell;
    if (!at) return;
    const [r, c] = at.split('-').map(Number), el = e.target, input = el.tagName === 'INPUT';
    const start = !input || el.selectionStart === 0, end = !input || el.selectionEnd === el.value.length;
    const to = { ArrowUp: [r - 1, c], ArrowDown: [r + 1, c], ...(input && { Enter: [r + 1, c] }), ...(start && { ArrowLeft: [r, c - 1] }), ...(end && { ArrowRight: [r, c + 1] }) }[e.key];
    if (!to || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    while (to[0] !== r && rows[to[0]] && !inView(rows[to[0]])) to[0] += to[0] > r ? 1 : -1; // step over hidden rows
    if (to[0] < 0 || to[0] >= rows.length || to[1] < 0 || to[1] >= days.length) { if (e.key === 'Enter') el.blur(); return; }
    focus(...to);
  }

  async function save() {
    if (busy) return;
    const D = draftRef.current, ids = { ...D.cellIds };
    const bad = Object.entries(D.grid).some(([, r]) => Object.values(r).some(v => v && v.startsWith('=')));
    if (bad) { app.toast('Finish the sums that start with "=" first.', true); return; }
    const list = cells.map(c => {
      ids[c.sub] = { ...ids[c.sub], [c.d]: ids[c.sub]?.[c.d] || newTxnId() };
      return { id: ids[c.sub][c.d], type, sub: c.sub, date: `${month}-${pad(c.d)}`, amount: c.amount, notes: D.notesGrid[c.sub]?.[c.d] || '', d: c.d };
    });
    setDraft({ ...D, cellIds: ids });
    setBusy(true);
    const done = await app.addEntries(list);
    setBusy(false);
    // Only cells the server confirmed are cleared, and only if they weren't changed meanwhile
    const live = store.get(key, null);
    if (live && done.size) {
      const next = { ...emptyDraft(), ...live };
      list.filter(e => done.has(e.id) && next.cellIds[e.sub]?.[e.d] === e.id).forEach(e => { next.grid = put(next.grid, e.sub, e.d, ''); next.notesGrid = put(next.notesGrid, e.sub, e.d, ''); });
      const filled = [next.grid, next.notesGrid].some(r => Object.values(r).some(x => Object.values(x).some(Boolean)));
      if (filled) store.set(key, next); else store.drop(key);
      if (latestKey.current === key) show(filled ? next : emptyDraft());
    }
    app.toast(done.size === list.length ? `Saved ${list.length} ${list.length === 1 ? 'entry' : 'entries'}` : 'Not saved. Your entries are still in the grid. Try again.', done.size !== list.length);
  }
  const latestKey = useRef(key); latestKey.current = key;

  function copyFixed() {
    const costs = fixedCosts(month, app.budgetsFor(yearOf(month)), app.txOf).filter(c => c.type === type && !Object.values(draftRef.current.grid[c.sub] || {}).some(Boolean));
    if (!costs.length) { app.toast(`No ${TYPE_LABEL[type].toLowerCase()} to copy. Costs are copied when they were about the same once in each of the last two months and aren't entered yet.`, true); return; }
    let D = draftRef.current;
    costs.forEach(c => { const d = Math.min(Number(c.last.date.slice(8)), last); D = { ...D, grid: put(D.grid, c.sub, d, String(c.last.amount)), notesGrid: put(D.notesGrid, c.sub, d, c.last.notes) }; });
    setDraft(D);
    app.toast(`${costs.map(c => c.sub).join(', ')} filled in from last month. Check and save.`);
  }
  async function clearAll() {
    if (await app.confirm({ title: 'Clear unsaved amounts?', text: `${cells.length} unsaved ${cells.length === 1 ? 'amount' : 'amounts'} in ${monthName(month)} will be removed.`, yes: 'Clear them', red: true })) setDraft(emptyDraft());
  }

  const whole = range.from === 1 && range.to === last;
  const move = n => setRange(r => { const size = Math.min(7, r.to - r.from + 1); const from = Math.max(1, Math.min(last - size + 1, n > 0 ? r.to + 1 : r.from - size)); return { from, to: from + size - 1 }; });
  const edge = (side, v) => { const n = parseInt(v, 10); if (!n) return; setRange(r => { const d = Math.max(1, Math.min(last, n)); return side === 'from' ? { from: d, to: Math.max(d, r.to) } : { from: Math.min(d, r.from), to: d }; }); };
  const notesFor = sub => app.pastNotes(type, sub);

  return (
    <section className="card flat" aria-label="Entry grid">
      <div className="row wrap sb" style={{ padding: '14px 16px 8px', gap: 10 }}>
        <div className="chips" role="group" aria-label="Type">{TYPES.map(t => <Chip key={t} on={t === type} onClick={() => setType(t)}>{TYPE_LABEL[t]}</Chip>)}</div>
        <div className="row wrap" style={{ gap: 6 }}>
          <IconButton name="prev" label="Earlier days" disabled={range.from === 1} onClick={() => move(-1)} />
          <DayInput label="From day" value={range.from} onCommit={v => edge('from', v)} /><span className="md">to</span>
          <DayInput label="To day" value={range.to} onCommit={v => edge('to', v)} /><strong className="md">{MONTHS[numOf(month) - 1]}</strong>
          <IconButton name="next" label="Later days" disabled={range.to === last} onClick={() => move(1)} />
          <button type="button" className="lnk md" onClick={() => setRange(whole ? week() : { from: 1, to: last })}>{whole ? 'Show a week' : 'Whole month'}</button>
        </div>
      </div>
      <div className="scroll" ref={box} onKeyDown={keys}>
        <table className="t g" style={{ minWidth: 212 + 92 + days.length * 62 }}>
          <colgroup><col style={{ width: 212 }} />{days.map(d => <col key={d.d} />)}<col style={{ width: 92 }} /></colgroup>
          <thead><tr><th scope="col">{heads.length ? <button type="button" className="lnk" onClick={() => fold(heads, !allFolded)}>{allFolded ? 'Open all' : 'Fold all'}</button> : 'Sub-category'}</th>{days.map(d => <th scope="col" key={d.d} className="r" style={d.today ? { color: 'var(--ink)', fontWeight: 700 } : null}>{d.today ? 'Today' : d.label.replace(/,| \w+$/g, '')}</th>)}<th scope="col" className="r tot">{MONTHS_LONG[numOf(month) - 1]}</th></tr></thead>
          <tbody>
            {rows.map((row, r) => <React.Fragment key={row.sub}>
              {row.head && <GroupHead category={row.category} color={app.colorOf(type, row.category)} days={days} folded={!!folded[row.category]} onFold={() => fold([row.category], !folded[row.category])}
                dayTotals={days.map(d => sum(row.group, x => savedOn(x.sub, d.d)) + sum(cells.filter(c => c.d === d.d && row.group.some(x => x.sub === c.sub)), c => c.amount))} total={sum(row.group, x => rowTotal(x.sub))} budget={groupBudget(row.group)} />}
              {inView(row) && <GridRow r={r} inner={!!row.group} sub={row.sub} first={row.first} category={row.category} color={app.colorOf(type, row.category)} days={days} values={draft.grid[row.sub]} notes={draft.notesGrid[row.sub]} saved={saved[row.sub]} total={rowTotal(row.sub)} adding={adding?.sub === row.sub ? adding.d : null} act={act} {...budgetOf(row.sub)} />}
            </React.Fragment>)}
          </tbody>
          <tfoot><tr><th scope="row">{type === 'Expense' ? 'All spending' : `All ${TYPE_LABEL[type].toLowerCase()}`}</th>{days.map(d => <td key={d.d} className="r">{dayTotal(d.d) ? num(dayTotal(d.d)) : ''}</td>)}<td className="r tot">{num(sum(rows, r => rowTotal(r.sub)))}</td></tr></tfoot>
        </table>
      </div>
      <div className="row wrap sb" style={{ padding: 16, borderTop: '1px solid var(--line)' }}>
        <div style={{ flex: '1 1 220px' }}>
          <strong>{cells.length ? `${cells.length} new ${cells.length === 1 ? 'entry' : 'entries'}, ${inr(draftSum)}` : 'Nothing waiting to be saved'}</strong>
          <div className="sm mut">{cells.length ? <>Yellow amounts aren't saved yet{hidden ? `, and ${hidden} ${hidden === 1 ? 'is' : 'are'} on other days` : ''}. {draft.savedAt && `Kept on this device at ${new Date(draft.savedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}. `}<button type="button" className="lnk" onClick={clearAll}>Clear</button></> : 'Type an amount, or a sum such as =100+50. Click a saved amount to edit it.'}</div>
        </div>
        <div className="row wrap">
          <button type="button" className="btn alt" onClick={copyFixed}>Copy last month's fixed costs</button>
          <button type="button" className="btn" disabled={!cells.length || busy} onClick={save}>{busy ? 'Saving…' : cells.length ? `Save ${cells.length} ${cells.length === 1 ? 'entry' : 'entries'}` : 'Save'}</button>
        </div>
      </div>
      {pop && <Pop pop={pop} onClose={() => setPop(null)}>
        <h3>{pop.sub}, {dayName(`${month}-${pad(pop.d)}`)}</h3>
        {pop.kind === 'note' ? (
          <NoteBox value={draft.notesGrid[pop.sub]?.[pop.d] || ''} past={notesFor(pop.sub)} onDone={() => setPop(null)}
            onChange={v => { const D = draftRef.current; setDraft({ ...D, notesGrid: put(D.notesGrid, pop.sub, pop.d, v) }); }} />
        ) : (
          <>
            {(saved[pop.sub]?.[pop.d] || []).map(t => <EntryRow key={t.id} entry={t} onEdit={t => { setPop(null); setEditing(t); }} />)}
            <button type="button" className="btn alt" onClick={() => { const r = rows.findIndex(x => x.sub === pop.sub); setAdding({ sub: pop.sub, d: pop.d }); setPop(null); focus(r, pop.d - range.from); }}>Add another amount</button>
          </>
        )}
      </Pop>}
      {editing && <Dialog title="Edit entry" onClose={() => setEditing(null)}><EditEntry entry={editing} onDone={() => setEditing(null)} /></Dialog>}
    </section>
  );
}

function DayInput({ label, value, onCommit }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const done = () => { onCommit(text); setText(String(value)); };
  return <input className="mini" type="number" aria-label={label} value={text} onChange={e => setText(e.target.value)} onBlur={done} onKeyDown={e => e.key === 'Enter' && done()} />;
}

function Pop({ pop, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const down = e => { if (!ref.current?.contains(e.target)) onClose(); };
    const key = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', down); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, []);
  return ReactDOM.createPortal(<div ref={ref} className="pop" role="dialog" aria-label="Cell details" style={{ left: pop.x, top: pop.y }}>{children}</div>, document.getElementById('app-root'));
}

function NoteBox({ value, past, onChange, onDone }) {
  return (
    <>
      <textarea className="in" rows={2} autoFocus aria-label="Note" placeholder="Add a note" value={value} onChange={e => onChange(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); onDone(); } }} />
      {past.length > 0 && <div className="chips">{past.slice(0, 4).map(n => <button type="button" key={n} className="chip sm cut" style={{ minHeight: 34, padding: '0 12px', maxWidth: 240 }} onClick={() => { onChange(n); onDone(); }}>{n}</button>)}</div>}
      <button type="button" className="btn alt" onClick={onDone}>Done</button>
    </>
  );
}

function HomePage() {
  const app = useApp();
  const { month, phone } = app;
  const waiting = phone ? store.get(PENDING_KEY, []).length : 0;
  return (
    <>
      <header className="head">
        <h1>Home</h1>
        <div className="row" style={{ gap: phone ? 0 : 8 }}>
          <MonthPicker value={month} onChange={app.setMonth} />
          <button type="button" className="btn alt only-desk" onClick={() => app.go('import')}>Import Excel or PDF</button>
          <span className="only-phone"><IconButton name="theme" label="Theme" onClick={app.openTheme} /><IconButton name="out" label="Sign out" onClick={app.signOut} /></span>
        </div>
      </header>
      {waiting > 0 && <button type="button" className="note b" onClick={() => app.go('add')}>{waiting} {waiting === 1 ? 'entry is' : 'entries are'} not saved yet. Open to save.</button>}
      <LeftToSpend month={month} />
      {phone ? <><Limits month={month} /><Calendar month={month} /></> : <div className="two"><div><EntryGrid month={month} /></div><div className="aside"><Calendar month={month} /></div></div>}
    </>
  );
}

/* ── Add entry (phone) ── */
const MAX_SHORTCUTS = 5;
function AddPage() {
  const app = useApp();
  const [list, setListState] = useState(() => { const l = store.get(PENDING_KEY, []); return Array.isArray(l) ? l.map(e => ({ ...e, _id: uid() })) : []; });
  const [pins, setPins] = useState(() => { const s = store.get(SHORTCUTS_KEY, []); return Array.isArray(s) ? s : []; });
  const [form, setForm] = useState({ type: 'Expense', sub: '', amount: '', notes: '', date: today() });
  const [all, setAll] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const amountRef = useRef(null);
  const set = part => setForm(f => ({ ...f, ...part }));
  const setList = l => { setListState(l); if (l.length) store.set(PENDING_KEY, l); else store.drop(PENDING_KEY); };

  const recent = [0, -1, -2].flatMap(n => app.txOf(addMonths(thisMonth(), n)));
  const tiles = useMemo(() => {
    const count = {};
    recent.filter(t => t.type === form.type && app.categoryOf(t.type, t.sub)).forEach(t => { count[t.sub] = (count[t.sub] || 0) + 1; });
    const used = Object.keys(count).sort((a, b) => count[b] - count[a]).map(sub => ({ type: form.type, subCategory: sub }));
    const rest = app.groups[form.type].flatMap(g => g.subs).map(sub => ({ type: form.type, subCategory: sub }));
    const seen = new Set();
    return [...pins.map(p => ({ type: p.type || 'Expense', subCategory: p.subCategory })), ...used, ...rest].filter(t => { const k = subKey(t.type, t.subCategory); return !seen.has(k) && seen.add(k); }).slice(0, MAX_SHORTCUTS);
  }, [pins, form.type, app.groups, recent.length]);
  const sub = form.sub && form.sub.startsWith(`${form.type}::`) ? form.sub : '';
  const name = sub.split('::')[1] || '';
  const amount = money(form.amount);
  const todays = app.txOf(thisMonth()).filter(t => t.date === today());

  let warning = '';
  if (form.type === 'Expense' && name && amount) {
    const line = monthPlan(form.date.slice(0, 7), app.budgetsFor(yearOf(form.date)), app.txOf).lines.find(l => l.sub === name);
    const over = line && line.limit > 0 ? line.spent + amount + sum(list.filter(e => e.subCategory === name && e.date.slice(0, 7) === form.date.slice(0, 7)), e => e.amount) - line.limit : 0;
    if (over > 0) warning = `${name} will be ${inr(over)} over its ${MONTHS_LONG[numOf(form.date) - 1]} budget`;
  }
  const entry = () => ({ _id: uid(), txnId: newTxnId(), date: form.date, type: form.type, parentCat: app.categoryOf(form.type, name) || name, subCategory: name, amount, notes: form.notes });
  const clear = () => { set({ amount: '', notes: '' }); setTimeout(() => amountRef.current?.focus(), 60); };
  function addToList() { setList([...list, entry()]); clear(); }

  async function send(items) {
    setBusy(true);
    const done = await app.addEntries(items.map(e => ({ id: e.txnId, date: e.date, type: e.type, sub: e.subCategory, amount: e.amount, notes: e.notes || '' })));
    setBusy(false);
    const left = (store.get(PENDING_KEY, []) || []).filter(e => !done.has(e.txnId)); // an entry leaves the list only once the server has it
    setList(left);
    app.toast(done.size === items.length ? `Saved ${items.length === 1 ? `${inrExact(items[0].amount)}, ${items[0].subCategory}` : `${items.length} entries`}` : 'Not saved. Your entry is still in the list. Try again.', done.size !== items.length);
  }
  function saveNow() { const e = entry(); setList([...list, e]); clear(); send([e]); }
  const ready = amount > 0 && name && form.date && !busy;
  const yesterday = addDays(today(), -1);

  return (
    <>
      <header className="head"><h1>Add entry</h1><IconButton name="x" label="Close" onClick={() => app.go('home')} /></header>
      <div className="md mut">Today: {todays.length} {todays.length === 1 ? 'entry' : 'entries'}, {inr(sum(todays.filter(t => t.type === 'Expense'), t => t.amount))} spent</div>
      <div className="chips one" role="group" aria-label="Type">{TYPES.map(t => <Chip key={t} on={t === form.type} onClick={() => set({ type: t })}>{TYPE_LABEL[t]}</Chip>)}</div>
      <label className="fld"><span>Amount</span><input ref={amountRef} className="in" style={{ height: 76, fontSize: 40, fontWeight: 800 }} inputMode="decimal" placeholder="₹0" value={form.amount} onChange={e => set({ amount: e.target.value.replace(/[^0-9.]/g, '') })} /></label>
      <div className="col tight">
        <div className="row sb"><span className="lab">What for?</span><button type="button" className="lnk md" onClick={() => setChoosing(true)}>Edit shortcuts</button></div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
          {tiles.map(t => { const k = subKey(t.type, t.subCategory), on = k === sub; return <button type="button" key={k} className={`chip${on ? ' on' : ''}`} aria-pressed={on} style={{ borderRadius: 10, padding: '6px 6px', whiteSpace: 'normal', lineHeight: 1.2, minHeight: 50, textAlign: 'center', fontSize: 15 }} onClick={() => { set({ type: t.type, sub: k }); setAll(false); amountRef.current?.focus(); }}>{!on && <Dot color={app.colorOf(t.type, app.categoryOf(t.type, t.subCategory))} />}{t.subCategory}</button>; })}
          <button type="button" className="chip" aria-expanded={all} style={{ borderRadius: 10, minHeight: 50, padding: 6, textAlign: 'center' }} onClick={() => setAll(!all)}>See all</button>
        </div>
        {(all || (sub && !tiles.some(t => subKey(t.type, t.subCategory) === sub))) && <SubSelect className="in" aria-label="Sub-category" types={[form.type]} value={sub} onChange={v => set({ sub: v })} />}
      </div>
      <Field label="Note"><input className="in" value={form.notes} onChange={e => set({ notes: e.target.value })} /></Field>
      {name && !form.notes && app.pastNotes(form.type, name).length > 0 && <div className="chips one">{app.pastNotes(form.type, name).slice(0, 4).map(n => <Chip key={n} onClick={() => set({ notes: n })}>{n}</Chip>)}</div>}
      <div className="col tight">
        <span className="lab">Date</span>
        <div className="chips"><Chip on={form.date === today()} onClick={() => set({ date: today() })}>Today</Chip><Chip on={form.date === yesterday} onClick={() => set({ date: yesterday })}>Yesterday</Chip>
          <input className="in" type="date" aria-label="Another date" style={{ width: 160, height: 44 }} value={form.date} onChange={e => e.target.value && set({ date: e.target.value })} /></div>
      </div>
      {warning && <div className="bad b md" style={{ textAlign: 'center' }}>{warning}</div>}
      <button type="button" className="btn wide" style={{ minHeight: 54 }} disabled={!ready} onClick={saveNow}>{busy ? 'Saving…' : 'Save entry'}</button>
      <button type="button" className="btn alt wide" disabled={!ready} onClick={addToList}>Add to list and save later</button>
      {list.length > 0 && (
        <section className="card col" aria-label="Not saved yet">
          <div className="row sb"><h2>Not saved yet</h2><strong>{inr(sum(list, e => e.amount))}</strong></div>
          <div>{list.map(e => <div className="ent" key={e._id}><div className="grow"><div className="cut" style={{ fontWeight: 600 }}>{e.subCategory}</div><div className="sm mut cut">{[dayName(e.date), e.notes].filter(Boolean).join(', ')}</div></div><strong>{inrExact(e.amount)}</strong><IconButton name="x" size={18} label={`Remove ${e.subCategory}`} disabled={busy} onClick={() => setList(list.filter(x => x._id !== e._id))} /></div>)}</div>
          <button type="button" className="btn" disabled={busy} onClick={() => send(list)}>{busy ? 'Saving…' : `Save ${list.length} ${list.length === 1 ? 'entry' : 'entries'}`}</button>
        </section>
      )}
      {choosing && <Dialog title="Shortcuts" onClose={() => setChoosing(false)}>
        <p className="md mut">Pick up to {MAX_SHORTCUTS}. Empty places show what you use most.</p>
        {TYPES.map(type => <div key={type} className="col tight"><h3>{TYPE_LABEL[type]}</h3><div className="chips">{app.groups[type].flatMap(g => g.subs).map(s => {
          const on = pins.some(p => (p.type || 'Expense') === type && p.subCategory === s);
          return <Chip key={s} on={on} disabled={!on && pins.length >= MAX_SHORTCUTS} onClick={() => { const next = on ? pins.filter(p => !((p.type || 'Expense') === type && p.subCategory === s)) : [...pins, { subCategory: s, parentCategory: app.categoryOf(type, s), type }]; setPins(next); store.set(SHORTCUTS_KEY, next); }}>{s}</Chip>;
        })}</div></div>)}
      </Dialog>}
    </>
  );
}
