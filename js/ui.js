/* Small pieces shared by the screens. */
const AppContext = React.createContext(null);
const useApp = () => useContext(AppContext);

const ICONS = {
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', add: 'M12 5v14M5 12h14', list: 'M5 6h14M5 12h14M5 18h9', budget: 'M4 7h16v12H4zM4 11h16M15 15h2',
  chart: 'M5 20V11M12 20V4M19 20v-6', search: 'M11 5a6 6 0 100 12 6 6 0 000-12zM16 16l4 4', edit: 'M5 19l1-4L16 5l3 3L9 18zM14 7l3 3',
  prev: 'M14 6l-6 6 6 6', next: 'M10 6l6 6-6 6', bin: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13', x: 'M6 6l12 12M18 6L6 18',
  out: 'M10 5H5v14h5M14 8l4 4-4 4M18 12H9', theme: 'M19 14A8 8 0 0110 5a8 8 0 109 9z', menu: 'M4 6h16M4 12h16M4 18h16', note: 'M6 4h12v16H6zM9 9h6M9 13h6', down: 'M6 10l6 6 6-6', up: 'M6 14l6-6 6 6',
};
function Icon({ name, size = 20 }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none' }}>
      <path d={ICONS[name]} />
    </svg>
  );
}
const IconButton = ({ name, label, size, ...rest }) => <button type="button" className="ib" aria-label={label} title={label} {...rest}><Icon name={name} size={size} /></button>;

const Dot = ({ color }) => <span aria-hidden="true" className="dot" style={{ background: color }} />;
const Bar = ({ pct, color, height }) => <div aria-hidden="true" className="track" style={{ height }}><i style={{ width: `${Math.max(0, Math.min(100, pct || 0))}%`, background: color }} /></div>;
const Field = ({ label, children }) => <label className="fld"><span>{label}</span>{children}</label>;
const Chip = ({ on, children, ...rest }) => <button type="button" className={`chip${on ? ' on' : ''}`} aria-pressed={!!on} {...rest}>{children}</button>;

function MonthPicker({ value, onChange }) {
  return (
    <div className="row" style={{ gap: 0 }}>
      <IconButton name="prev" label="Previous month" onClick={() => onChange(addMonths(value, -1))} />
      <input type="month" aria-label="Month" className="monthin" value={value} onChange={e => e.target.value && onChange(e.target.value)} />
      <IconButton name="next" label="Next month" onClick={() => onChange(addMonths(value, 1))} />
    </div>
  );
}

function YearPicker({ value, onChange, max }) {
  return (
    <div className="row" style={{ gap: 0 }}>
      <IconButton name="prev" label="Previous year" onClick={() => onChange(value - 1)} />
      <strong style={{ fontSize: 17 }}>{value}</strong>
      <IconButton name="next" label="Next year" disabled={max && value >= max} onClick={() => onChange(value + 1)} />
    </div>
  );
}

// Every sub-category, grouped. The value is "Type::Sub-category".
function SubSelect({ value, onChange, types = TYPES, blank, ...rest }) {
  const { groups } = useApp();
  const found = types.some(type => groups[type].some(g => g.subs.some(s => subKey(type, s) === value)));
  return (
    <select value={value || ''} onChange={e => onChange(e.target.value)} {...rest}>
      {(blank || !value) && <option value="">{blank || 'Choose one'}</option>}
      {value && !found && <option value={value}>{value.split('::')[1]}</option>}
      {types.flatMap(type => groups[type].map(g => (
        <optgroup key={type + g.category} label={type === 'Expense' ? g.category : `${TYPE_LABEL[type]}: ${g.category}`}>
          {g.subs.map(s => <option key={s} value={subKey(type, s)}>{s}</option>)}
        </optgroup>
      )))}
    </select>
  );
}

function Dialog({ title, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const back = document.activeElement;
    if (!ref.current.contains(document.activeElement)) ref.current.focus();
    const key = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); back?.focus?.(); };
  }, []);
  return (
    <div className="veil" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <section ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="card dlg col" style={{ outline: 0 }}>
        <div className="row sb"><h2>{title}</h2><IconButton name="x" label="Close" onClick={onClose} /></div>
        {children}
      </section>
    </div>
  );
}

function EditEntry({ entry, onDone }) {
  const app = useApp();
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setForm({ amount: String(entry.amount), date: entry.date, sub: subKey(entry.type, entry.sub), notes: entry.notes }), [entry.id]);
  if (!form) return null;
  const set = part => setForm(f => ({ ...f, ...part }));
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    const [type, sub] = form.sub.split('::');
    const ok = await app.updateEntry(entry, { amount: money(form.amount), date: form.date, type, sub, notes: form.notes });
    setBusy(false);
    if (ok) onDone();
  }
  async function remove() { if (await app.deleteEntry(entry)) onDone(); }
  return (
    <form className="col" onSubmit={save}>
      <Field label="Amount"><input className="in amt" inputMode="decimal" value={form.amount} onChange={e => set({ amount: cleanAmount(e.target.value) })} /></Field>
      <Field label="Date"><input className="in" type="date" value={form.date} onChange={e => set({ date: e.target.value })} /></Field>
      <Field label="Sub-category"><SubSelect className="in" value={form.sub} onChange={sub => set({ sub })} /></Field>
      <Field label="Note"><input className="in" value={form.notes} onChange={e => set({ notes: e.target.value })} /></Field>
      <button className="btn" disabled={busy || !money(form.amount) || !form.date || !form.sub}>{busy ? 'Saving…' : 'Save changes'}</button>
      <button type="button" className="btn red" disabled={busy} onClick={remove}><Icon name="bin" size={18} />Delete entry</button>
    </form>
  );
}

function EntryRow({ entry, onEdit, showDate }) {
  const { colorOf } = useApp();
  return (
    <div className="ent">
      <div className="grow">
        <div className="cut" style={{ fontWeight: 600 }}><Dot color={colorOf(entry.type, entry.category)} />{entry.sub}</div>
        <div className="sm mut cut">{[showDate && dayName(entry.date), entry.type !== 'Expense' && TYPE_LABEL[entry.type], entry.notes].filter(Boolean).join(', ') || 'No note'}</div>
      </div>
      <strong>{inrExact(entry.amount)}</strong>
      <IconButton name="edit" size={18} label={`Edit ${entry.sub}, ${inrExact(entry.amount)}`} onClick={() => onEdit(entry)} />
    </div>
  );
}
