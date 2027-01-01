/* Shared constants, helpers and the server call. Loaded before every screen. */
const { useState, useEffect, useMemo, useRef, useCallback, useContext } = React;

const TYPES = ['Expense', 'Income', 'Savings', 'Payoff'];
const TYPE_LABEL = { Expense: 'Spending', Income: 'Income', Savings: 'Savings', Payoff: 'Loans and cards' };
const TYPE_COLOR = { Expense: 'var(--bar)', Income: 'var(--inc)', Savings: 'var(--sav)', Payoff: 'var(--loan)' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const pad = n => String(n).padStart(2, '0');
const sum = (list, get = x => x) => list.reduce((total, item) => total + get(item), 0);
const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; // the device's own day, not UTC
const today = () => isoDay(new Date());
const thisMonth = () => today().slice(0, 7);
const monthKey = (y, m) => `${y}-${pad(m)}`;
const yearOf = m => Number(m.slice(0, 4));
const numOf = m => Number(m.slice(5, 7));
const daysIn = m => new Date(yearOf(m), numOf(m), 0).getDate();
function addMonths(m, n) { const d = new Date(yearOf(m), numOf(m) - 1 + n, 1); return monthKey(d.getFullYear(), d.getMonth() + 1); }
function addDays(day, n) { const [y, m, d] = day.split('-').map(Number); return isoDay(new Date(y, m - 1, d + n)); }
const yearMonths = y => MONTHS.map((_, i) => monthKey(y, i + 1));
const monthName = m => `${MONTHS_LONG[numOf(m) - 1]} ${yearOf(m)}`;
function dayName(day, withYear) {
  const [y, m, d] = day.split('-').map(Number);
  const week = new Date(y, m - 1, d).toLocaleDateString('en-IN', { weekday: 'short' });
  return `${week}, ${d} ${MONTHS[m - 1]}${withYear ? ` ${y}` : ''}`;
}

const num = (n, digits = 0) => Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: digits });
const inr = n => `${n < 0 ? '-' : ''}₹${num(Math.abs(Math.round(n || 0)))}`;
const inrExact = n => `₹${num(n, 2)}`;
function short(n) {
  const a = Math.abs(n), sign = n < 0 ? '-' : '';
  if (a >= 100000) return `${sign}${(a / 100000).toFixed(1).replace(/\.0$/, '')}L`;
  if (a >= 1000) return `${sign}${(a / 1000).toFixed(a < 10000 ? 1 : 0).replace(/\.0$/, '')}k`;
  return `${sign}${Math.round(a)}`;
}
const cleanAmount = s => String(s ?? '').replace(/[₹,\s]/g, '');
function money(s) { const n = parseFloat(cleanAmount(s)); return isNaN(n) || n < 0 ? 0 : Math.round(n * 100) / 100; }

// "=1400+210" → "1610". Only digits and arithmetic are accepted.
function evalSum(text) {
  const raw = text.replace(/^=/, '');
  if (!raw.trim() || !/^[0-9\s+\-*/().]+$/.test(raw)) return '';
  try {
    const n = new Function(`return (${raw})`)();
    return typeof n === 'number' && isFinite(n) && n >= 0 ? String(Math.round(n * 100) / 100) : '';
  } catch { return ''; }
}

let rowSeq = 0;
const uid = () => ++rowSeq;
// The browser names each entry, so a retried save never adds the same entry twice
function newTxnId() {
  const rand = Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(16).padStart(2, '0')).join('');
  return `txn_${Date.now()}_${rand}`;
}

const store = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} },
  drop(key) { try { localStorage.removeItem(key); } catch {} },
};
const PENDING_KEY = 'expenseManager_pendingEntries';
const COUNTS_KEY = 'expenseManager_entryCounts';
const FOLDED_KEY = 'expenseManager_foldedCategories';
const MENU_KEY = 'expenseManager_menuOpen';
const SHORTCUTS_KEY = 'expenseManager_quickSlots';
const SHOPS_KEY = 'expenseManager_shopCategories';

// Card bills repeat spending that is already entered, so they are recorded but never added up
const isCardBill = t => t.type === 'Payoff' && /credit card/i.test(t.sub || t.category || '');
const countable = t => !isCardBill(t);
const subKey = (type, sub) => `${type}::${sub}`;

async function callServer(payload) {
  const storage = window.AUTH_STORAGE || sessionStorage;
  const token = storage.getItem((window.AUTH_STORAGE_KEYS || { sessionToken: 'expenseManager_sessionToken' }).sessionToken);
  const headers = { 'Content-Type': 'application/json', 'X-Client-Info': 'expense-manager-react-v8' };
  if (window.EXPENSE_SUPABASE_ANON_KEY) headers.apikey = window.EXPENSE_SUPABASE_ANON_KEY;
  if (token) headers['X-Session-Token'] = token;
  const response = await fetch(`${window.EXPENSE_SUPABASE_URL}/functions/v1/${window.EXPENSE_SUPABASE_FUNCTION_NAME}`, {
    method: 'POST', headers, body: JSON.stringify(payload),
  });
  const result = await response.json();
  if (result?.error === 'UNAUTHORIZED') window.appAuth?.handleUnauthorized?.(result.message);
  return result;
}

function showLoading(on) { document.getElementById('loadingOverlay')?.classList.toggle('hidden', !on); }

/* Money rules used by Home, Budget and Analytics */

// Spending against budget for one month. Yearly costs use the money set aside for them, so a big bill isn't "overspending".
function monthPlan(month, budgets, txOf) {
  const m = numOf(month);
  const spentIn = (key, mo) => sum(txOf(mo).filter(t => subKey(t.type, t.sub) === key), t => t.amount);
  const lines = budgets.filter(b => b.type === 'Expense').map(b => {
    const key = subKey(b.type, b.sub);
    const spent = spentIn(key, month);
    if (!b.paidYearly) return { ...b, limit: b.months[m - 1], spent, counted: spent };
    const before = yearMonths(yearOf(month)).slice(0, m - 1);
    const limit = Math.max(0, sum(b.months.slice(0, m)) - sum(before, mo => spentIn(key, mo)));
    return { ...b, limit, spent, counted: Math.max(0, spent - limit) };
  });
  const known = new Set(lines.map(l => subKey('Expense', l.sub)));
  const other = sum(txOf(month).filter(t => t.type === 'Expense' && !known.has(subKey('Expense', t.sub))), t => t.amount);
  return {
    lines,
    limit: sum(lines.filter(l => !l.paidYearly), l => l.limit),
    spent: sum(lines, l => l.counted) + other,
    allSpent: sum(lines, l => l.spent) + other,
  };
}

// Same bill, about the same amount, once in each of the last two months: rent, nanny, internet and so on
function steadyCosts(month, budgets, txOf) {
  const once = (b, mo) => { const list = txOf(mo).filter(t => t.type === b.type && t.sub === b.sub); return list.length === 1 ? list[0] : null; };
  return budgets.filter(b => !b.paidYearly && countable(b)).flatMap(b => {
    const last = once(b, addMonths(month, -1)), before = once(b, addMonths(month, -2));
    if (!last || !before || Math.abs(last.amount - before.amount) > last.amount * 0.1) return [];
    const planned = b.months[numOf(month) - 1];
    const paid = txOf(month).some(t => t.type === b.type && t.sub === b.sub);
    return planned > 0 || paid ? [{ ...b, last, planned, paid }] : []; // a budget of 0 means it has stopped
  });
}
const fixedCosts = (month, budgets, txOf) => steadyCosts(month, budgets, txOf).filter(c => !c.paid);

const typeTotal = (txs, type) => sum(txs.filter(t => t.type === type && countable(t)), t => t.amount);
const typeBudget = (budgets, type, i) => sum(budgets.filter(b => b.type === type && countable({ type, sub: b.sub })), b => b.months[i]);

function downloadCsv(name, rows) {
  // A leading =, +, - or @ would run as a formula when the file is opened in Excel
  const cell = v => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s) && isNaN(Number(s))) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const url = URL.createObjectURL(new Blob(['\uFEFF' + rows.map(r => r.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
