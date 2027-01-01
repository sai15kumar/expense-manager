/* The app: loads and keeps the data, and shows one screen at a time. */
const PAGES = [['home', 'Home', 'home'], ['transactions', 'Transactions', 'list'], ['budget', 'Budget', 'budget'], ['analytics', 'Analytics', 'chart']];
const CATEGORY_COLOR = { 'fixed living': 0, groceries: 1, children: 2, lifestyle: 3, food: 4, transport: 5, utilities: 6, purchases: 7, maintenance: 8, others: 9 };
const NO_ENTRIES = [], NO_BUDGETS = [], NO_GROUPS = { Expense: [], Income: [], Savings: [], Payoff: [] };

function usePhone() {
  const query = '(max-width: 767px)';
  const [phone, setPhone] = useState(() => matchMedia(query).matches);
  useEffect(() => { const m = matchMedia(query), on = () => setPhone(m.matches); m.addEventListener('change', on); return () => m.removeEventListener('change', on); }, []);
  return phone;
}

function App() {
  const [signedIn, setSignedIn] = useState(false);
  const [page, setPage] = useState('home');
  const [look, setLook] = useState(() => window.appTheme.get());
  const [lookOpen, setLookOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(() => store.get(MENU_KEY, false) === true);
  const [target, setTarget] = useState(null); // filters passed to Transactions
  const [month, setMonth] = useState(thisMonth());
  const [months, setMonths] = useState({});   // "2027-01" → entries
  const [budgets, setBudgets] = useState({}); // 2027 → sub-categories with 12 monthly amounts
  const [budgetEdits, setBudgetEdits] = useState({}); // kept while you look at other screens
  const [failed, setFailed] = useState('');
  const [attempt, setAttempt] = useState(0); // goes up when "Try again" is pressed, so each screen loads what it needs
  const [note, setNote] = useState(null);
  const [ask, setAsk] = useState(null);
  const phone = usePhone();
  const monthsRef = useRef({}), busyRef = useRef({}), changedRef = useRef({}), budgetBusy = useRef({}), session = useRef(0);

  const toast = useCallback((text, bad) => setNote({ text, bad, id: uid() }), []);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(null), note.bad ? 7000 : 3500); return () => clearTimeout(t); }, [note]);

  const putMonth = (m, list) => { monthsRef.current = { ...monthsRef.current, [m]: list }; setMonths(monthsRef.current); };

  // The category always comes from the category list, because some older entries carry a different one
  const anyBudgets = budgets[yearOf(month)] || Object.values(budgets)[0] || NO_BUDGETS;
  const parents = useMemo(() => Object.fromEntries(anyBudgets.map(b => [subKey(b.type, b.sub), b.category])), [anyBudgets]);
  const groups = useMemo(() => {
    const g = { Expense: [], Income: [], Savings: [], Payoff: [] };
    anyBudgets.forEach(b => { let c = g[b.type].find(x => x.category === b.category); if (!c) g[b.type].push(c = { category: b.category, subs: [] }); c.subs.push(b.sub); });
    return anyBudgets.length ? g : NO_GROUPS;
  }, [anyBudgets]);
  const shown = useMemo(() => Object.fromEntries(Object.entries(months).map(([m, list]) => [m, list.map(t => ({ ...t, category: parents[subKey(t.type, t.sub)] || t.category }))])), [months, parents]);

  async function fetchMonth(m) {
    const start = changedRef.current[m] || 0, who = session.current;
    const result = await callServer({ action: 'getExpensesByMonth', year: yearOf(m), month: numOf(m) });
    if (who !== session.current) return;
    if (!result?.success) throw new Error(result?.message || 'Could not load');
    if ((changedRef.current[m] || 0) !== start) return fetchMonth(m); // something was saved meanwhile, so this answer is old
    putMonth(m, Object.values(result.expensesByDate || {}).flat().map(e => ({
      id: e.id, date: e.date, type: e.type, category: e.parentCategory || e.category, sub: e.detail || e.category, amount: Number(e.amount) || 0, notes: e.notes || '',
    })));
  }
  const loadMonths = useCallback(async (list, fresh) => {
    const need = list.filter(m => fresh || !monthsRef.current[m]);
    try {
      await Promise.all(need.map(m => busyRef.current[m] || (busyRef.current[m] = fetchMonth(m).finally(() => { delete busyRef.current[m]; }))));
      return true;
    } catch (e) { console.error('[APP] load failed', e); if (window.appAuth?.isSignedIn()) setFailed("Some entries didn't load, so totals may be incomplete."); return false; }
  }, []);
  const loadBudgets = useCallback(async (year, fresh) => {
    if (!fresh && budgetBusy.current[year]) return budgetBusy.current[year];
    const who = session.current;
    return (budgetBusy.current[year] = (async () => {
      try {
        const result = await callServer({ action: 'getBudgets', year });
        if (who !== session.current) return false;
        if (!result?.success || !result.year) throw new Error(result?.message || 'Could not load');
        setBudgets(b => ({ ...b, [year]: result.budgets.map(x => ({ id: x.id, type: x.type, category: x.parentCategory || x.category, sub: x.category, paidYearly: x.paidYearly, months: x.months, updatedAt: x.updatedAt })) }));
        return true;
      } catch (e) { console.error('[APP] budgets failed', e); delete budgetBusy.current[year]; if (window.appAuth?.isSignedIn()) setFailed("Your budgets didn't load."); return false; }
    })());
  }, []);

  /* auth.js calls these after sign-in, sign-out and when a saved sign-in is restored */
  useEffect(() => {
    window.initializeAppAfterAuth = () => { setSignedIn(true); return true; };
    window.loadHomeData = () => {};
    window.resetAppInitialization = () => {
      session.current++; monthsRef.current = {}; busyRef.current = {}; budgetBusy.current = {};
      setSignedIn(false); setMonths({}); setBudgets({}); setBudgetEdits({}); setPage('home'); setFailed(''); setAsk(null);
    };
    showLoading(false);
    if (window.appAuth?.isSignedIn()) setSignedIn(true);
    return () => { delete window.initializeAppAfterAuth; delete window.loadHomeData; delete window.resetAppInitialization; };
  }, []);

  const yearBudgets = budgets[yearOf(month)] || NO_BUDGETS;
  useEffect(() => {
    if (!signedIn) return;
    if (!monthsRef.current[month]) showLoading(true);
    Promise.all([loadMonths([month]), loadBudgets(yearOf(month))]).finally(() => showLoading(false));
    return () => showLoading(false);
  }, [signedIn, month, attempt]);
  useEffect(() => { if (signedIn) loadMonths(homeMonths(month, yearBudgets)); }, [signedIn, month, yearBudgets, attempt]);
  // Coming back to the tab later shows what was entered on another device
  useEffect(() => {
    let last = Date.now();
    const on = () => { if (document.visibilityState === 'visible' && Date.now() - last > 60000 && window.appAuth?.isSignedIn()) { last = Date.now(); loadMonths([month], true); } };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, [month]);

  const touch = m => { changedRef.current[m] = (changedRef.current[m] || 0) + 1; };
  const change = (m, fn) => { touch(m); if (monthsRef.current[m]) putMonth(m, fn(monthsRef.current[m])); };

  // Saves entries and returns the ids the server has. After a failure it looks again, in case the save went through.
  async function addEntries(list) {
    if (!list.length) return new Set();
    const categoryOf = e => parents[subKey(e.type, e.sub)] || e.sub;
    const inMonths = [...new Set(list.map(e => e.date.slice(0, 7)))];
    try {
      const result = await callServer({ action: 'saveExpenses', date: list[0].date, expenses: list.map(e => ({ id: e.id, date: e.date, type: e.type, category: categoryOf(e), detail: e.sub, amount: e.amount, notes: e.notes || '' })) });
      if (result?.success) {
        inMonths.forEach(m => change(m, old => {
          const have = new Set(old.map(t => t.id));
          return [...old, ...list.filter(e => e.date.startsWith(m) && !have.has(e.id)).map(e => ({ id: e.id, date: e.date, type: e.type, category: categoryOf(e), sub: e.sub, amount: e.amount, notes: e.notes || '' }))];
        }));
        return new Set(list.map(e => e.id));
      }
    } catch (e) { console.error('[APP] save failed', e); }
    if (!window.appAuth?.isSignedIn()) return new Set();
    try { await Promise.all(inMonths.map(m => fetchMonth(m))); } catch { return new Set(); }
    const have = new Set(inMonths.flatMap(m => (monthsRef.current[m] || []).map(t => t.id)));
    return new Set(list.map(e => e.id).filter(id => have.has(id)));
  }
  async function updateEntry(entry, part) {
    const category = parents[subKey(part.type, part.sub)] || (part.sub === entry.sub ? entry.category : part.sub);
    try {
      const result = await callServer({ action: 'updateExpense', id: entry.id, date: part.date, type: part.type, category, detail: part.sub, amount: part.amount, notes: part.notes });
      if (!result?.success) throw new Error(result?.message);
      change(entry.date.slice(0, 7), old => old.filter(t => t.id !== entry.id));
      change(part.date.slice(0, 7), old => [...old, { id: entry.id, category, ...part }]);
      toast('Changes saved');
      return true;
    } catch (e) { console.error('[APP] update failed', e); toast('Not saved. Your changes are still here. Try again.', true); return false; }
  }
  async function deleteEntry(entry) {
    if (!await confirm({ title: 'Delete this entry?', text: `${entry.sub}, ${inrExact(entry.amount)}, ${dayName(entry.date, true)}`, yes: 'Delete', red: true })) return false;
    try {
      const result = await callServer({ action: 'deleteExpense', id: entry.id });
      if (!result?.success) throw new Error(result?.message);
      change(entry.date.slice(0, 7), old => old.filter(t => t.id !== entry.id));
      toast('Entry deleted');
      return true;
    } catch (e) { console.error('[APP] delete failed', e); toast('Not deleted. Try again.', true); return false; }
  }
  const confirm = question => new Promise(resolve => setAsk({ ...question, resolve }));
  const answer = yes => { ask.resolve(yes); setAsk(null); };

  async function signOut() {
    const unsaved = Object.values(budgetEdits).some(y => Object.keys(y).length);
    if (unsaved && !await confirm({ title: 'Sign out?', text: 'Your unsaved budget changes will be lost.', yes: 'Sign out', red: true })) return;
    window.appAuth?.logout();
  }
  const go = (to, filters) => { setTarget(filters || null); if (filters?.month) setMonth(filters.month); setPage(to); window.scrollTo(0, 0); };

  const notesIndex = useMemo(() => {
    const map = {};
    Object.keys(shown).sort().reverse().forEach(m => [...shown[m]].sort((a, b) => (a.date < b.date ? 1 : -1)).forEach(t => { if (!t.notes) return; const k = subKey(t.type, t.sub), l = map[k] || (map[k] = []); if (!l.includes(t.notes)) l.push(t.notes); }));
    return map;
  }, [shown]);

  if (!signedIn) return note ? <div role="status" className={`msg${note.bad ? ' err' : ''}`}>{note.text}</div> : null;

  const app = {
    month, setMonth, phone, page, target, go, toast, confirm, signOut, openTheme: () => setLookOpen(true), groups, attempt,
    txOf: m => shown[m] || NO_ENTRIES, ready: list => list.every(m => months[m]), loadMonths,
    budgetsFor: y => budgets[y] || NO_BUDGETS, loadBudgets, setBudgets, budgetEdits, setBudgetEdits,
    addEntries, updateEntry, deleteEntry,
    categoryOf: (type, sub) => parents[subKey(type, sub)], subsOf: (type, category) => (groups[type].find(g => g.category === category)?.subs || []).map(s => subKey(type, s)),
    colorOf: (type, category) => (type === 'Expense' ? `var(--k${CATEGORY_COLOR[(category || '').toLowerCase()] ?? 9})` : TYPE_COLOR[type]),
    pastNotes: (type, sub) => notesIndex[subKey(type, sub)] || NO_ENTRIES,
  };
  const at = page === 'import' || page === 'add' ? 'home' : page;
  const Screen = { home: HomePage, add: AddPage, transactions: TransactionsPage, budget: BudgetPage, analytics: AnalyticsPage, import: ImportPage }[page];
  const nav = ([id, label, icon]) => <button type="button" key={id} className={`navb${at === id ? ' on' : ''}`} aria-current={at === id ? 'page' : undefined} title={menuOpen ? undefined : label} onClick={() => go(id)}><Icon name={icon} /><span className="lbl">{label}</span></button>;
  const toggleMenu = () => { store.set(MENU_KEY, !menuOpen); setMenuOpen(!menuOpen); };
  const tab = ([id, label, icon]) => <button type="button" key={id} className={page === id ? 'on' : ''} aria-current={page === id ? 'page' : undefined} onClick={() => go(id)}><Icon name={icon} size={22} />{label === 'Transactions' ? 'Entries' : label}</button>;
  return (
    <AppContext.Provider value={app}>
      <div className={`shell${menuOpen ? ' wide' : ''}`}>
        <nav className="side" aria-label="Main"><div className="brandrow"><button type="button" className="ib" aria-expanded={menuOpen} aria-label={menuOpen ? 'Shrink menu' : 'Expand menu'} title={menuOpen ? 'Shrink menu' : 'Expand menu'} onClick={toggleMenu}><Icon name="menu" /></button><div className="brand lbl">Expense Manager</div></div>{PAGES.map(nav)}<button type="button" className="navb" style={{ marginTop: 'auto' }} title={menuOpen ? undefined : 'Theme'} onClick={() => setLookOpen(true)}><Icon name="theme" /><span className="lbl">Theme</span></button><button type="button" className="navb" title={menuOpen ? undefined : 'Sign out'} onClick={signOut}><Icon name="out" /><span className="lbl">Sign out</span></button></nav>
        <main className="page">
          {failed && <div className="note err row sb wrap" role="alert"><span>{failed}</span><button type="button" className="btn alt" onClick={() => { setFailed(''); setAttempt(n => n + 1); }}>Try again</button></div>}
          <Screen key={page} />
        </main>
        <nav className="tabbar" aria-label="Main">{PAGES.slice(0, 2).map(tab)}<button type="button" className="plusb" aria-label="Add entry" onClick={() => go('add')}><Icon name="add" size={26} /></button>{PAGES.slice(2).map(tab)}</nav>
      </div>
      {lookOpen && <Dialog title="Theme" onClose={() => setLookOpen(false)}><div className="chips">{[['light', 'Light'], ['dark', 'Dark'], ['device', 'Same as device']].map(([id, label]) => <Chip key={id} on={look === id} onClick={() => { window.appTheme.set(id); setLook(id); }}>{label}</Chip>)}</div><p className="md mut">Your choice is remembered on this device.</p></Dialog>}
      {ask && <Dialog title={ask.title} onClose={() => answer(false)}><p>{ask.text}</p><div className="row wrap" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn alt" onClick={() => answer(false)}>{ask.no || 'Cancel'}</button><button type="button" autoFocus className="btn" style={ask.red ? { background: '#b3261e', color: '#fff' } : null} onClick={() => answer(true)}>{ask.yes}</button></div></Dialog>}
      {note && <div key={note.id} role="status" className={`msg${note.bad ? ' err' : ''}`}>{note.text}</div>}
    </AppContext.Provider>
  );
}

ReactDOM.createRoot(document.getElementById('app-root')).render(<App />);
