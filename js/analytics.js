/* Analytics: forecast, spending against budget, savings, money left and trends. */
function AnalyticsPage() {
  const app = useApp();
  const now = thisMonth(), nowYear = yearOf(now);
  const [mode, setMode] = useState(numOf(now) <= 3 ? 'last' : 'year'); // early in the year, last year is still the useful view. 'year' | 'last' | 'custom'
  const [year, setYear] = useState(nowYear);
  const [last, setLast] = useState(12);
  const [custom, setCustom] = useState([]);
  const [customYear, setCustomYear] = useState(nowYear);
  const [types, setTypes] = useState(new Set(TYPES));
  const [pick, setPick] = useState(null);
  const [asTable, setAsTable] = useState(false);

  const months = useMemo(() => (mode === 'year' ? yearMonths(year) : mode === 'last' ? Array.from({ length: last }, (_, i) => addMonths(now, i - last + 1)) : [...custom].sort()), [mode, year, last, custom, now]);
  const past = months.filter(m => m <= now);      // months that have started
  const years = [...new Set(months.map(yearOf))];
  // Money set aside for yearly costs is worked out from January, so those months are needed too
  const needed = [...new Set([...past, ...years.flatMap(y => yearMonths(y).filter(m => m <= (past[past.length - 1] || '')))])];
  const neededKey = needed.join();
  useEffect(() => { app.loadMonths(needed); years.forEach(y => app.loadBudgets(y)); }, [neededKey, years.join(), app.attempt]);
  const ready = app.ready(needed) && years.every(y => app.budgetsFor(y).length);
  useEffect(() => setPick(null), [mode, year, last, custom]);

  const budgetOf = (type, m) => typeBudget(app.budgetsFor(yearOf(m)), type, numOf(m) - 1);
  const data = useMemo(() => past.map(m => {
    const plan = monthPlan(m, app.budgetsFor(yearOf(m)), app.txOf), t = Object.fromEntries(TYPES.map(type => [type, typeTotal(app.txOf(m), type)]));
    return { m, plan, ...t, any: app.txOf(m).length > 0, savingsPlan: budgetOf('Savings', m), left: t.Income - t.Expense - t.Savings - t.Payoff };
  }), [neededKey, ready, mode, months, app.txOf(now), app.budgetsFor(nowYear), app.budgetsFor(year)]);
  const used = data.filter(d => d.any);
  const label = mode === 'year' ? String(year) : mode === 'last' ? `the last ${last} months` : `${months.length} ${months.length === 1 ? 'month' : 'months'}`;
  const mLabel = m => (app.phone && months.length > 6 ? MONTHS[numOf(m) - 1][0] : MONTHS[numOf(m) - 1]) + (years.length > 1 && !app.phone && (m === months[0] || numOf(m) === 1) ? ` ${String(yearOf(m)).slice(2)}` : '');

  const overMonths = used.filter(d => d.plan.limit > 0 && d.plan.spent > d.plan.limit);
  const spent = sum(data, d => d.Expense), planned = sum(data, d => budgetOf('Expense', d.m));
  const active = pick && data.find(d => d.m === pick);
  const flip = t => setTypes(s => { const n = new Set(s); if (n.has(t)) { if (n.size > 1) n.delete(t); } else n.add(t); return n; });

  function exportCsv() {
    const keys = {};
    past.forEach((m, i) => app.txOf(m).forEach(t => { const k = [t.type, t.category, t.sub].join('\u0001'); (keys[k] = keys[k] || Array(past.length).fill(0))[i] += t.amount; }));
    downloadCsv(`analytics-${label.replace(/\s+/g, '-')}.csv`, [['Type', 'Category', 'Sub-category', ...past.map(monthName), 'Total'], ...Object.keys(keys).sort().map(k => [...k.split('\u0001'), ...keys[k], sum(keys[k])])]);
  }

  const shownTypes = TYPES.filter(t => types.has(t));
  return (
    <>
      <header className="head"><h1>Analytics</h1><button type="button" className="btn alt" disabled={!used.length} onClick={exportCsv}>Export</button></header>
      <Forecast />
      <div className="chips">
        <div className={`chip${mode === 'year' ? ' on' : ''} row`} style={{ padding: 0, gap: 0 }}>
          <button type="button" className="ib" style={{ color: 'inherit', background: 'none' }} aria-label="Previous year" onClick={() => { setMode('year'); setYear(y => (mode === 'year' ? y - 1 : y)); }}><Icon name="prev" size={18} /></button>
          <button type="button" aria-pressed={mode === 'year'} onClick={() => setMode('year')} style={{ height: 42 }}>{year}</button>
          <button type="button" className="ib" style={{ color: 'inherit', background: 'none' }} aria-label="Next year" disabled={year >= nowYear} onClick={() => { setMode('year'); setYear(y => (mode === 'year' ? y + 1 : y)); }}><Icon name="next" size={18} /></button>
        </div>
        {[3, 6, 12].map(n => <Chip key={n} on={mode === 'last' && last === n} onClick={() => { setMode('last'); setLast(n); }}>Last {n} months</Chip>)}
        <Chip on={mode === 'custom'} onClick={() => { if (!custom.length) setCustom([now]); setMode('custom'); }}>Choose months</Chip>
      </div>
      {mode === 'custom' && <section className="card col"><div className="row sb wrap"><YearPicker value={customYear} onChange={setCustomYear} max={nowYear} /><span className="md mut">{custom.length} chosen</span></div>
        <div className="chips">{yearMonths(customYear).map(m => <Chip key={m} on={custom.includes(m)} disabled={m > now} onClick={() => setCustom(c => (c.includes(m) ? c.filter(x => x !== m) : [...c, m]))}>{MONTHS[numOf(m) - 1]}</Chip>)}</div></section>}
      {!months.length ? <div className="card">Choose at least one month.</div> : !ready ? <div className="card mut">Loading…</div> : !used.length ? <div className="card">No entries in {label} yet. Try another year.</div> : <>
        <section className="card row wrap" style={{ gap: '24px 36px', alignItems: 'flex-start' }} aria-label="Spending against budget">
          <div style={{ flex: '3 1 420px', minWidth: 0 }}>
            <h2>{overMonths.length ? `${overMonths.length} of ${used.length} ${used.length === 1 ? 'month' : 'months'} went over budget` : past.length < months.length ? 'Spending is within budget so far' : `Spending stayed within budget in ${label}`}</h2>
            <p className="md mut">{inr(spent)} spent against {inr(planned)} planned{past.length < months.length ? ' so far' : ''}. Click a month to see its entries.</p>
            <SpendChart data={data} months={months} mLabel={mLabel} pick={pick} onPick={m => setPick(p => (p === m ? null : m))} limitOf={m => monthPlan(m, app.budgetsFor(yearOf(m)), app.txOf).limit} />
            <div className="row wrap md mut" style={{ marginTop: 10, gap: '4px 18px' }}><span className="key"><i style={{ background: 'var(--bar)' }} />Within budget</span><span className="key"><i style={{ background: 'var(--over)' }} />Over budget</span><span>Dashed line: that month's budget</span></div>
            {data.some(d => d.plan.allSpent > d.plan.spent) && <p className="sm mut" style={{ marginTop: 6 }}>Bars leave out yearly costs paid from money set aside. The total above includes them.</p>}
          </div>
          {active && <MonthEntries d={active} />}
        </section>
        <div style={{ display: 'grid', gridTemplateColumns: app.phone ? 'minmax(0,1fr)' : 'repeat(2, minmax(0,1fr))', gap: 20 }}>
          <section className="card"><h2>{savingsTitle(used)}</h2><p className="md mut">{inr(sum(data, d => d.Savings))} saved{sum(data, d => d.savingsPlan) ? ` of ${inr(sum(data, d => d.savingsPlan))} planned. Dashed line: monthly target` : ''}</p>
            <Columns data={data} months={months} mLabel={mLabel} value={d => d.Savings} target={d => d.savingsPlan} color="var(--sav)" name="saved" /></section>
          <section className="card"><h2>{leftTitle(used)}</h2><p className="md mut">Income minus spending, savings, loans and insurance. {inr(sum(data, d => d.left))} in all</p>
            <Columns data={data} months={months} mLabel={mLabel} value={d => d.left} color="var(--left)" name="left" /></section>
        </div>
        <section className="card">
          <div className="row sb wrap"><div><h2>Income, and where it went</h2><p className="md mut">Spending includes loans and insurance. Card bills aren't counted.</p></div><div className="chips"><Chip on={!asTable} onClick={() => setAsTable(false)}>Chart</Chip><Chip on={asTable} onClick={() => setAsTable(true)}>Table</Chip></div></div>
          {asTable ? <IncomeTable data={data} /> : <IncomeChart data={data} months={months} mLabel={mLabel} />}
        </section>
        <div className="chips" role="group" aria-label="Types to show"><span className="md b">Show</span><Chip on={types.size === 4} onClick={() => setTypes(new Set(TYPES))}>All</Chip>{TYPES.map(t => <Chip key={t} on={types.has(t) && types.size < 4} onClick={() => (types.size === 4 ? setTypes(new Set([t])) : flip(t))}>{TYPE_LABEL[t]}</Chip>)}</div>
        {shownTypes.map(t => <TypeTable key={t} type={t} months={months} past={past} label={label} />)}
        <TopFive types={shownTypes.filter(t => t !== 'Income')} past={past} />
        <MonthTable types={shownTypes} past={past} />
      </>}
    </>
  );
}

const thousands = n => (Math.abs(n) >= 1000 ? `${Math.round(n / 1000)}k` : String(Math.round(n)));
const savingsTitle = used => {
  const withPlan = used.filter(d => d.savingsPlan > 0), hit = withPlan.filter(d => d.Savings >= d.savingsPlan).length;
  return withPlan.length ? `Savings reached the target in ${hit} of ${withPlan.length} ${withPlan.length === 1 ? 'month' : 'months'}` : 'Savings by month';
};
const leftTitle = used => {
  const bad = used.filter(d => d.left < 0);
  return !bad.length ? 'Money was left every month' : bad.length === 1 ? `More went out than came in during ${MONTHS_LONG[numOf(bad[0].m) - 1]}` : `More went out than came in during ${bad.length} months`;
};

function Forecast() {
  const app = useApp();
  const month = thisMonth(), day = Number(today().slice(8)), last = daysIn(month), name = MONTHS_LONG[numOf(month) - 1];
  const budgets = app.budgetsFor(yearOf(month));
  useEffect(() => { app.loadBudgets(yearOf(month)); app.loadMonths(homeMonths(month, budgets)); }, [month, budgets, app.attempt]);
  if (!budgets.length || !app.ready(homeMonths(month, budgets))) return <section className="hero"><div className="b mut">{name} forecast</div><div className="big" style={{ fontSize: 34 }}>…</div></section>;
  const plan = monthPlan(month, budgets, app.txOf);
  if (!plan.limit) return <section className="hero"><div className="b mut">{name} forecast</div><h2>Set a {name} budget to see a forecast</h2><button type="button" className="lnk" style={{ color: 'inherit' }} onClick={() => app.go('budget')}>Go to Budget</button></section>;
  if (day < 7) return <section className="hero"><div className="b mut">{name} {yearOf(month)} forecast</div><div style={{ fontSize: app.phone ? 24 : 32, fontWeight: 800, lineHeight: 1.15 }}>{inr(plan.spent)} of {inr(plan.limit)} spent so far</div><p className="mut">The forecast starts on 7 {name}, when there are enough days to go by.</p></section>;
  // Regular bills count once; everything else carries on at the pace so far
  const steady = Object.fromEntries(steadyCosts(month, budgets, app.txOf).filter(c => c.type === 'Expense').map(c => [c.sub, c]));
  // A few payments that add up to about the same each month, such as subscriptions
  const usual = sub => { const [a, b] = [-1, -2].map(n => app.txOf(addMonths(month, n)).filter(t => t.type === 'Expense' && t.sub === sub)), x = sum(a, t => t.amount), y = sum(b, t => t.amount); return a.length && a.length === b.length && a.length <= 4 && Math.abs(x - y) <= x * 0.05 ? x : null; };
  const lines = plan.lines.map(l => ({ ...l, end: l.paidYearly ? l.counted : steady[l.sub] ? (steady[l.sub].paid ? l.spent : steady[l.sub].planned) : usual(l.sub) !== null ? Math.max(l.spent, usual(l.sub)) : l.spent / day * last }));
  const end = sum(lines, l => l.end) + plan.spent - sum(plan.lines, l => l.counted), gap = end - plan.limit;
  const worst = lines.filter(l => !l.paidYearly && l.end - l.limit > 1).sort((a, b) => (b.end - b.limit) - (a.end - a.limit)).slice(0, 3);
  return (
    <section className="hero row wrap sb" style={{ gap: '18px 44px' }} aria-label="Forecast">
      <div style={{ flex: '1 1 360px' }}><div className="b mut">{name} {yearOf(month)} forecast</div><div style={{ fontSize: app.phone ? 26 : 34, fontWeight: 800, lineHeight: 1.15 }} data-testid="forecast">About {inr(Math.abs(gap))} {gap > 0 ? 'over' : 'under'} budget by {last} {name}</div><p className="md mut">At your pace so far, spending ends near {inr(end)} against a {inr(plan.limit)} budget. Regular bills are counted once.</p></div>
      {worst.length > 0 && <div style={{ flex: '0 1 360px', minWidth: 240 }}>{worst.map(l => <div key={l.sub} className="row sb" style={{ padding: '9px 0', borderBottom: '1px solid var(--hero-track)' }}><strong>{l.sub}</strong><strong className="bad">{inr(l.end - l.limit)} over</strong></div>)}</div>}
    </section>
  );
}

// Labels sit above the tallest part, so leave room for them
function SpendChart({ data, months, mLabel, pick, onPick, limitOf }) {
  const H = 210, limits = Object.fromEntries(months.map(m => [m, limitOf(m)])), max = Math.max(1, ...data.map(d => d.plan.spent), ...Object.values(limits)), y = v => v / max * (H - 26);
  return <div className={months.length > 12 ? 'scroll' : ''}><div style={{ minWidth: months.length > 12 ? months.length * 40 : 0 }}>
    <div className="ch" style={{ height: H, marginTop: 10 }}>{months.map(m => {
      const d = data.find(x => x.m === m), spent = d?.plan.spent || 0, limit = limits[m], over = limit > 0 ? Math.max(0, spent - limit) : 0;
      return <button type="button" key={m} className={`c${pick === m ? ' on' : ''}`} disabled={!d} style={{ opacity: 1 }} aria-pressed={pick === m} aria-label={`${monthName(m)}: ${inr(spent)} spent, ${inr(limit)} budget`} data-tip={`${monthName(m)}\n${inr(spent)} spent\n${inr(limit)} budget${over ? `\n${inr(over)} over` : ''}`} onClick={() => onPick(m)}>
        {spent > 0 && <span className="v" style={{ fontSize: months.length > 9 ? 12 : 13 }}>{over || months.length <= 6 ? thousands(spent) : ''}</span>}
        {over > 0 && <i style={{ height: Math.max(2, y(over) - 2), marginBottom: 2, background: 'var(--over)', borderRadius: '4px 4px 0 0' }} />}
        <i style={{ height: y(spent - over), background: 'var(--bar)', borderRadius: over ? 0 : '4px 4px 0 0' }} />
        {limit > 0 && <span className="ln" style={{ bottom: y(limit) }} />}
      </button>;
    })}</div><div className="xs">{months.map(m => <span key={m}>{mLabel(m)}</span>)}</div></div></div>;
}

function Columns({ data, months, mLabel, value, target, color, name }) {
  const H = 150, vals = data.map(value), goals = target ? data.map(target) : [], top = Math.max(1, ...vals, ...goals), low = Math.min(0, ...vals), room = 22, scale = (H - room * (low < 0 ? 2 : 1)) / (top - low), down = low < 0 ? -low * scale + room : 0;
  return <div><div className="ch" style={{ height: H, marginTop: 10, borderBottom: low < 0 ? 0 : undefined }}>
    {low < 0 && <span style={{ position: 'absolute', left: 0, right: 0, bottom: down, borderTop: '1px solid var(--ctl)' }} />}
    {months.map(m => { const d = data.find(x => x.m === m), v = d ? value(d) : 0, h = Math.abs(v) * scale, goal = d && target ? target(d) : 0;
      return <div key={m} className="c" tabIndex={d ? 0 : undefined} role="img" aria-label={`${monthName(m)}: ${inr(v)} ${name}${goal ? `, target ${inr(goal)}` : ''}`} data-tip={d ? `${monthName(m)}\n${inr(v)} ${name}${goal ? `\n${inr(goal)} target` : ''}` : undefined}>
        {d && v !== 0 && <><span className="v" style={{ position: 'absolute', bottom: v > 0 ? down + h : down - h - 20, fontSize: 12 }}>{thousands(v)}</span><i style={{ position: 'absolute', height: Math.max(1, h), bottom: v > 0 ? down : down - h, background: v > 0 ? color : 'var(--over)', borderRadius: v > 0 ? '4px 4px 0 0' : '0 0 4px 4px' }} /></>}
        {goal > 0 && <span className="ln" style={{ bottom: down + goal * scale }} />}
      </div>; })}
  </div><div className="xs">{months.map(m => <span key={m}>{mLabel(m)}</span>)}</div></div>;
}

const FLOW = [['Income', 'Income', 'var(--inc)', d => d.Income], ['out', 'Spending and loans', 'var(--over)', d => d.Expense + d.Payoff], ['Savings', 'Savings', 'var(--sav)', d => d.Savings]];
function IncomeChart({ data, months, mLabel }) {
  const H = 170, max = Math.max(1, ...data.flatMap(d => FLOW.map(f => f[3](d))));
  return <><div className="ch" style={{ height: H, marginTop: 12 }}>{months.map(m => { const d = data.find(x => x.m === m);
    return <div key={m} className="c" style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 2 }} tabIndex={d ? 0 : undefined} role="img" aria-label={d ? `${monthName(m)}: ${FLOW.map(f => `${f[1]} ${inr(f[3](d))}`).join(', ')}` : monthName(m)} data-tip={d ? `${monthName(m)}\n${FLOW.map(f => `${f[1]}: ${inr(f[3](d))}${f[0] !== 'Income' && d.Income ? ` (${Math.round(f[3](d) / d.Income * 100)}%)` : ''}`).join('\n')}` : undefined}>
      {d && FLOW.map(f => <i key={f[0]} style={{ width: '24%', maxWidth: 16, height: f[3](d) / max * (H - 10), background: f[2], borderRadius: '4px 4px 0 0' }} />)}</div>; })}</div>
    <div className="xs">{months.map(m => <span key={m}>{mLabel(m)}</span>)}</div>
    <div className="row wrap md mut" style={{ marginTop: 10, gap: '4px 18px' }}>{FLOW.map(f => <span className="key" key={f[0]}><i style={{ background: f[2] }} />{f[1]}</span>)}</div></>;
}
function IncomeTable({ data }) {
  const pct = (v, d) => (d ? `${Math.round(v / d * 100)}%` : '');
  const line = (name, d) => <tr key={name}><th scope="row" className="nw">{name}</th><td className="r">{inr(d.Income)}</td><td className="r">{inr(d.Expense + d.Payoff)}</td><td className="r mut">{pct(d.Expense + d.Payoff, d.Income)}</td><td className="r">{inr(d.Savings)}</td><td className="r mut">{pct(d.Savings, d.Income)}</td></tr>;
  return <div className="scroll"><table className="t"><thead><tr><th>Month</th><th className="r">Income</th><th className="r">Spending and loans</th><th className="r">% of income</th><th className="r">Savings</th><th className="r">% of income</th></tr></thead><tbody>{data.map(d => line(monthName(d.m), d))}</tbody><tfoot>{line('Total', Object.fromEntries(TYPES.map(t => [t, sum(data, d => d[t])])))}</tfoot></table></div>;
}

function MonthEntries({ d }) {
  const app = useApp();
  const list = app.txOf(d.m).filter(t => t.type === 'Expense').sort((a, b) => b.amount - a.amount), gap = d.plan.spent - d.plan.limit, name = MONTHS_LONG[numOf(d.m) - 1];
  return <div style={{ flex: '1 1 250px', minWidth: 0 }} data-testid="month-entries"><h2>{name}: {d.plan.limit ? `${inr(Math.abs(gap))} ${gap > 0 ? 'over' : 'under'}` : inr(d.plan.spent)}</h2><p className="md mut">The largest entries</p>
    {list.slice(0, 5).map(t => <div className="ent" key={t.id}><div className="grow"><div className="cut" style={{ fontWeight: 600 }}>{t.notes || t.sub}</div><div className="sm mut">{t.notes ? `${t.sub}, ` : ''}{dayName(t.date)}</div></div><strong>{inr(t.amount)}</strong></div>)}
    <button type="button" className="lnk" style={{ marginTop: 10 }} onClick={() => app.go('transactions', { month: d.m, types: ['Expense'] })}>See all {name} entries</button></div>;
}

// Budget against actual for each category; click one for its sub-categories
function TypeTable({ type, months, past, label }) {
  const app = useApp();
  const [open, setOpen] = useState(null);
  const more = type === 'Expense' || type === 'Payoff'; // going over is bad for these, good for income and savings
  const txs = past.map(m => app.txOf(m).filter(t => t.type === type && countable(t)));
  const plan = (sub, list) => sum(list, m => app.budgetsFor(yearOf(m)).find(b => b.type === type && b.sub === sub)?.months[numOf(m) - 1] || 0);
  const subsList = {};
  app.groups[type].forEach(g => g.subs.filter(s => countable({ type, sub: s })).forEach(s => { subsList[s] = g.category; }));
  txs.flat().forEach(t => { if (!subsList[t.sub]) subsList[t.sub] = t.category; });
  const yearly = new Set(past.length ? app.budgetsFor(yearOf(past[0])).filter(b => b.paidYearly).map(b => b.sub) : []);
  const subs = Object.entries(subsList).map(([sub, category]) => {
    const by = past.map((m, i) => ({ spent: sum(txs[i].filter(t => t.sub === sub), t => t.amount), plan: plan(sub, [m]) }));
    return { sub, category, by, spent: sum(by, b => b.spent), plan: sum(by, b => b.plan), full: plan(sub, months), yearly: yearly.has(sub) };
  }).filter(s => s.spent || s.plan || s.full);
  const cats = [...new Set(subs.map(s => s.category))].map(category => {
    const list = subs.filter(s => s.category === category).sort((a, b) => b.spent - a.spent), by = past.map((_, i) => ({ spent: sum(list, s => s.by[i].spent), plan: sum(list, s => s.by[i].plan) }));
    return { category, list, by, spent: sum(list, s => s.spent), plan: sum(list, s => s.plan), full: sum(list, s => s.full) };
  }).sort((a, b) => (more ? (b.spent - b.plan) - (a.spent - a.plan) : b.spent - a.spent));
  if (!cats.length) return null;
  const rest = past.length < months.length, total = { spent: sum(cats, c => c.spent), plan: sum(cats, c => c.plan), full: sum(cats, c => c.full), by: past.map((_, i) => ({ spent: sum(cats, c => c.by[i].spent), plan: sum(cats, c => c.by[i].plan) })) };
  const used = past.filter((_, i) => past.some((m, j) => i === j && app.txOf(m).length)).length || 1;
  const verb = { Expense: 'Spent', Income: 'Received', Savings: 'Saved', Payoff: 'Paid' }[type];
  const diff = x => { const g = x.spent - x.plan; if (!x.plan) return <span className="mut">No budget</span>; if (Math.abs(g) < 1) return 'On budget'; return <span className={(g > 0) === more ? 'bad' : 'ok'}>{inr(Math.abs(g))} {g > 0 ? 'over' : 'under'}</span>; };
  const overs = x => `${x.by.filter(b => (more ? b.plan > 0 && b.spent > b.plan : b.plan > 0 && b.spent < b.plan)).length} of ${past.length}`;
  const worst = cats.filter(c => c.plan && c.spent - c.plan > 1).slice(0, 2).map(c => c.category);
  const title = type === 'Expense' ? (worst.length ? `${worst.join(' and ')} went over the most` : 'Every category stayed within budget') : TYPE_LABEL[type];
  const cells = x => <>{rest && <td className="r mut">{inr(x.full)}</td>}<td className="r">{inr(x.plan)}</td><td className="r b">{inr(x.spent)}</td><td className="r">{inr(x.spent / used)}</td><td className="r b nw">{diff(x)}</td><td className="r">{overs(x)}</td></>;
  return (
    <section className="card" aria-label={`${TYPE_LABEL[type]} by category`}>
      <h2>{title}</h2><p className="md mut">{type === 'Expense' ? '' : `${inr(total.spent)} in ${label}. `}Click a category to see its sub-categories, then one of those to see its entries.{type === 'Payoff' ? " Card bills aren't counted." : ''}</p>
      <div className="scroll"><table className="t" style={{ minWidth: 640 }}>
        <thead><tr><th>Category</th>{rest && <th className="r">Full budget</th>}<th className="r">Budget{rest ? ' so far' : ''}</th><th className="r">{verb}</th><th className="r">Monthly average</th><th className="r">Difference</th><th className="r">{more ? 'Months over' : 'Months short'}</th></tr></thead>
        <tbody>{cats.map(c => <React.Fragment key={c.category}>
          <tr className={open === c.category ? 'on' : ''}><th scope="row" className="nw"><button type="button" className="lnk" style={{ fontWeight: 600 }} aria-expanded={open === c.category} onClick={() => setOpen(open === c.category ? null : c.category)}><Dot color={app.colorOf(type, c.category)} />{c.category}</button></th>{cells(c)}</tr>
          {open === c.category && c.list.map(s => <tr key={s.sub}><th scope="row" className="nw" style={{ paddingLeft: 30 }}><button type="button" className="lnk md" style={{ fontWeight: 500 }} onClick={() => app.go('transactions', { types: [type], subs: [subKey(type, s.sub)], range: { from: `${past[0]}-01`, to: `${past[past.length - 1]}-${pad(daysIn(past[past.length - 1]))}` } })}>{s.sub}</button>{s.yearly && <span className="sm mut"> yearly</span>}</th>{cells(s)}</tr>)}
        </React.Fragment>)}</tbody>
        <tfoot><tr><th scope="row">All {TYPE_LABEL[type].toLowerCase()}</th>{cells(total)}</tr></tfoot>
      </table></div>
    </section>
  );
}

function TopFive({ types, past }) {
  const app = useApp();
  const lists = types.map(type => { const map = {}; past.flatMap(app.txOf).filter(t => t.type === type && countable(t)).forEach(t => { map[t.category] = (map[t.category] || 0) + t.amount; }); return { type, items: Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, 5) }; }).filter(l => l.items.length);
  if (!lists.length) return null;
  return <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: 20 }}>{lists.map(l => <section className="card col" key={l.type}><h2>Top {TYPE_LABEL[l.type].toLowerCase()}</h2>{l.items.map(([c, v]) => <div key={c}><div className="row sb md"><span>{c}</span><strong>{inr(v)}</strong></div><div style={{ marginTop: 5 }}><Bar pct={v / l.items[0][1] * 100} color={app.colorOf(l.type, c)} /></div></div>)}</section>)}</div>;
}

function MonthTable({ types, past }) {
  const app = useApp();
  const arrow = (type, v, was) => { if (was === undefined || v === was || (!v && !was)) return null; const up = v > was, good = type === 'Income' || type === 'Savings' ? up : !up; return <span className={good ? 'ok' : 'bad'} role="img" aria-label={up ? 'up' : 'down'} title={`${up ? 'Up' : 'Down'} ${inr(Math.abs(v - was))} from the month before`}>{up ? ' ▲' : ' ▼'}</span>; };
  return (
    <section className="card"><h2>Month by month</h2><p className="md mut">Arrows compare with the month before. Card bills are listed but not added to the totals.</p>
      <div className="scroll"><table className="t md" style={{ minWidth: 220 + past.length * 84 }}>
        <thead><tr><th>Category</th>{past.map(m => <th key={m} className="r nw">{MONTHS[numOf(m) - 1]} {String(yearOf(m)).slice(2)}</th>)}<th className="r">Total</th></tr></thead>
        {types.map(type => {
          const map = {};
          past.forEach((m, i) => app.txOf(m).filter(t => t.type === type).forEach(t => { const k = isCardBill(t) ? 'Card bills' : t.category; (map[k] = map[k] || Array(past.length).fill(0))[i] += t.amount; }));
          const rows = Object.entries(map).sort((a, b) => sum(b[1]) - sum(a[1]));
          if (!rows.length) return null;
          const totals = past.map(m => typeTotal(app.txOf(m), type));
          return <tbody key={type}><tr className="sec"><th scope="rowgroup" className="nw">{TYPE_LABEL[type]}</th>{totals.map((v, i) => <td key={i} className="r nw">{num(v)}{arrow(type, v, totals[i - 1])}</td>)}<td className="r">{num(sum(totals))}</td></tr>
            {rows.map(([c, vals]) => <tr key={c}><th scope="row" className={c === 'Card bills' ? 'mut nw' : 'nw'}>{c !== 'Card bills' && <Dot color={app.colorOf(type, c)} />}{c}</th>{vals.map((v, i) => <td key={i} className="r nw">{v ? num(v) : ''}{arrow(type, v, vals[i - 1])}</td>)}<td className="r b">{num(sum(vals))}</td></tr>)}</tbody>;
        })}
      </table></div></section>
  );
}
