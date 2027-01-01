import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-google-id-token, x-session-token, x-user-email',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const DEFAULT_GOOGLE_CLIENT_ID = '443549607958-j392cki6rankqqi597sav782hg80adon.apps.googleusercontent.com';

type Payload = {
  action?: string;
  date?: string;
  year?: number;
  month?: number;
  id?: string;
  budgets?: Array<{ category: string; type?: string; monthlyBudget?: number; yearlyBudget?: number }>;
  expenses?: Array<{ id?: string; date?: string; type?: string; category?: string; detail?: string; amount?: number | string; notes?: string }>;
  notes?: string;
  category?: string;
  amount?: number | string;
  type?: string;
  detail?: string;
  paidYearly?: boolean;
  changes?: Array<{ id?: string; month?: number; amount?: number | string }>;
};

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json'
    }
  });
}

function normalizeType(value: string | null | undefined) {
  const key = (value || '').toString().trim().toLowerCase();
  const map: Record<string, string> = {
    expense: 'Expense',
    expenses: 'Expense',
    income: 'Income',
    payoff: 'Payoff',
    payoffs: 'Payoff',
    savings: 'Savings',
    saving: 'Savings'
  };
  return map[key] || (value || 'Expense').toString().trim();
}

function generateTxnId() {
  return `txn_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
}

// The browser names each entry, so retrying a save that already went through adds nothing twice.
function isValidTxnId(value: unknown): value is string {
  return typeof value === 'string' && /^txn_[A-Za-z0-9_-]{8,60}$/.test(value);
}

function formatDateKey(dateValue: string | Date) {
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// ── Sign-in ────────────────────────────────────────────────────────────────
// A Google ID token is exchanged once for a session token signed by this server.
// Nothing the browser says about its own email address is ever trusted.

const SESSION_TTL_SECONDS = 12 * 60 * 60;
const SESSION_PREFIX = 'expense-session-v1';

function toBase64Url(bytes: Uint8Array) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value: string) {
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

// The signing key is the service role key, which never leaves the server.
function getSessionKey(secret: string) {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

async function createSessionToken(email: string, secret: string) {
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const body = toBase64Url(new TextEncoder().encode(JSON.stringify({ email, exp: expiresAt })));
  const signature = await crypto.subtle.sign(
    'HMAC',
    await getSessionKey(secret),
    new TextEncoder().encode(`${SESSION_PREFIX}.${body}`)
  );
  return `${body}.${toBase64Url(new Uint8Array(signature))}`;
}

async function verifySessionToken(token: string, secret: string) {
  try {
    const [body, signature, extra] = token.split('.');
    if (!body || !signature || extra !== undefined) return null;

    const valid = await crypto.subtle.verify(
      'HMAC',
      await getSessionKey(secret),
      fromBase64Url(signature),
      new TextEncoder().encode(`${SESSION_PREFIX}.${body}`)
    );
    if (!valid) return null;

    const session = JSON.parse(new TextDecoder().decode(fromBase64Url(body)));
    if (!session.email || !(Number(session.exp) > Date.now() / 1000)) return null;
    return session.email as string;
  } catch {
    return null;
  }
}

// Returns the verified email, or null if Google does not vouch for the token.
async function verifyGoogleToken(token: string) {
  const verifyUrl = new URL('https://oauth2.googleapis.com/tokeninfo');
  verifyUrl.searchParams.set('id_token', token);

  const verifyResponse = await fetch(verifyUrl);
  if (!verifyResponse.ok) return null;

  const payload = await verifyResponse.json();
  const clientId = Deno.env.get('GOOGLE_CLIENT_ID') || DEFAULT_GOOGLE_CLIENT_ID;
  const emailVerified = payload.email_verified === 'true' || payload.email_verified === true;
  if (payload.aud !== clientId || !emailVerified || !payload.email) return null;

  return payload.email.toString().trim().toLowerCase() as string;
}

async function getVerifiedEmail(request: Request, secret: string) {
  const sessionToken = request.headers.get('X-Session-Token');
  if (sessionToken) return await verifySessionToken(sessionToken, secret);

  const googleToken = request.headers.get('X-Google-Id-Token');
  if (googleToken) return await verifyGoogleToken(googleToken);

  return null;
}

async function getAllowedUser(supabase: ReturnType<typeof createClient>, email: string) {
  const { data, error } = await supabase
    .from('allowed_users')
    .select('email, role')
    .eq('email', email)
    .eq('active', true)
    .maybeSingle();

  // A database problem must not look like "access denied", which would sign the user out.
  if (error) throw error;

  return data as { email: string; role: string } | null;
}

function buildCategoryGroups(rows: Array<Record<string, unknown>>) {
  const grouped: Record<string, Array<{ category: string; details: string[] }>> = {
    Expense: [],
    Income: [],
    Savings: [],
    Payoff: []
  };

  const tempMap: Record<string, Map<string, Set<string>>> = {
    Expense: new Map(),
    Income: new Map(),
    Savings: new Map(),
    Payoff: new Map()
  };

  for (const row of rows || []) {
    const type = normalizeType((row.type || '').toString());
    const parent = (row.category || '').toString().trim();
    const detail = (row.detail || '').toString().trim();

    if (!parent || !(type in tempMap)) continue;

    if (!tempMap[type].has(parent)) {
      tempMap[type].set(parent, new Set());
    }

    if (detail) {
      tempMap[type].get(parent)?.add(detail);
    }
  }

  for (const type of Object.keys(tempMap)) {
    grouped[type] = Array.from(tempMap[type].entries()).map(([category, details]) => ({
      category,
      details: Array.from(details)
    }));
  }

  return grouped;
}

async function getCategories(supabase: ReturnType<typeof createClient>) {
  const { data, error } = await supabase
    .from('category_master')
    .select('type, category, detail, budget_monthly, sort_order')
    .eq('active', true)
    .order('sort_order', { ascending: true })
    .order('category', { ascending: true });

  if (error) throw error;

  const categories = (data || []).map((row) => ({
    name: (row.detail || row.category || '').toString().trim(),
    type: normalizeType(row.type),
    budget: Number(row.budget_monthly || 0),
    parentCategory: (row.category || '').toString().trim(),
    detail: (row.detail || '').toString().trim()
  }));

  return {
    success: true,
    categories,
    categoryGroups: buildCategoryGroups((data || []) as Array<Record<string, unknown>>)
  };
}

async function getBudgets(supabase: ReturnType<typeof createClient>) {
  const { data, error } = await supabase
    .from('category_master')
    .select('type, category, detail, budget_monthly, budget_yearly, updated_at')
    .eq('active', true)
    .order('type', { ascending: true })
    .order('category', { ascending: true });

  if (error) throw error;

  return {
    success: true,
    budgets: (data || []).map((row) => ({
      type: normalizeType(row.type),
      category: (row.detail || row.category || '').toString().trim(),
      monthlyBudget: Number(row.budget_monthly || 0),
      yearlyBudget: Number(row.budget_yearly || 0),
      updatedAt: row.updated_at ? new Date(row.updated_at as string).toISOString() : null
    }))
  };
}

// Every sub-category with its 12 monthly budgets for one year
async function getYearBudgets(supabase: ReturnType<typeof createClient>, year: number) {
  const [categories, months] = await Promise.all([
    supabase
      .from('category_master')
      .select('id, type, category, detail, budget_monthly, paid_yearly, updated_at, sort_order')
      .eq('active', true)
      .order('sort_order', { ascending: true })
      .order('category', { ascending: true })
      .order('detail', { ascending: true }),
    supabase.from('monthly_budgets').select('category_id, month, amount, updated_at').eq('year', year)
  ]);
  if (categories.error) throw categories.error;
  if (months.error) throw months.error;

  const byCategory = new Map<string, Array<{ month: number; amount: number; updated_at: string }>>();
  for (const row of months.data || []) {
    if (!byCategory.has(row.category_id)) byCategory.set(row.category_id, []);
    byCategory.get(row.category_id)?.push(row);
  }

  return {
    success: true,
    year,
    budgets: (categories.data || []).map((row) => {
      const values = Array(12).fill(Number(row.budget_monthly || 0));
      let updatedAt: string | null = null;
      for (const item of byCategory.get(row.id) || []) {
        values[item.month - 1] = Number(item.amount || 0);
        if (item.updated_at && (!updatedAt || item.updated_at > updatedAt)) updatedAt = item.updated_at;
      }
      return {
        id: row.id,
        type: normalizeType(row.type),
        parentCategory: (row.category || '').toString().trim(),
        category: (row.detail || row.category || '').toString().trim(),
        paidYearly: Boolean(row.paid_yearly),
        months: values,
        updatedAt
      };
    })
  };
}

async function saveYearBudgets(supabase: ReturnType<typeof createClient>, payload: Payload) {
  const year = Number(payload.year);
  const changes = payload.changes || [];
  const now = new Date().toISOString();
  const rows = changes.map((change) => ({
    category_id: (change.id || '').toString(),
    year,
    month: Number(change.month),
    amount: Number(change.amount),
    updated_at: now
  }));

  const valid = Number.isInteger(year) && year >= 2000 && year <= 2100 && rows.length > 0 && rows.every((row) =>
    row.category_id && Number.isInteger(row.month) && row.month >= 1 && row.month <= 12 && Number.isFinite(row.amount) && row.amount >= 0);
  if (!valid) return { success: false, message: 'Some budget amounts are not valid. Nothing was saved.' };

  const { error } = await supabase.from('monthly_budgets').upsert(rows, { onConflict: 'category_id,year,month' });
  if (error) throw error;

  return { success: true, message: 'Budgets saved successfully', count: rows.length };
}

async function setPaidYearly(supabase: ReturnType<typeof createClient>, payload: Payload) {
  if (!payload.id) return { success: false, message: 'Missing category id' };
  const { error } = await supabase
    .from('category_master')
    .update({ paid_yearly: Boolean(payload.paidYearly) })
    .eq('id', payload.id);
  if (error) throw error;
  return { success: true };
}

async function getMonthlyBudget(supabase: ReturnType<typeof createClient>) {
  const { data, error } = await supabase
    .from('category_master')
    .select('type, budget_monthly')
    .eq('active', true);

  if (error) throw error;

  const budget = {
    expense: 0,
    income: 0,
    savings: 0,
    payoff: 0
  };

  for (const row of data || []) {
    const typeKey = normalizeType(row.type).toLowerCase() as keyof typeof budget;
    if (typeKey in budget) {
      budget[typeKey] += Number(row.budget_monthly || 0);
    }
  }

  return { success: true, budget };
}

async function getExpensesByMonth(supabase: ReturnType<typeof createClient>, payload: Payload) {
  const year = Number(payload.year);
  const month = Number(payload.month);

  if (!year || !month) {
    return { success: false, message: 'Missing year or month' };
  }

  const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
  const endDate = new Date(Date.UTC(year, month, 0)).toISOString().split('T')[0];

  const { data, error } = await supabase
    .from('transactions')
    .select('id, entry_date, type, category, detail, amount, notes, created_at, status')
    .neq('status', 'DELETED')
    .gte('entry_date', startDate)
    .lte('entry_date', endDate)
    .order('entry_date', { ascending: true })
    .order('created_at', { ascending: true });

  if (error) throw error;

  const expensesByDate: Record<string, unknown[]> = {};

  for (const row of data || []) {
    const dateKey = formatDateKey(row.entry_date);
    if (!dateKey) continue;

    if (!expensesByDate[dateKey]) {
      expensesByDate[dateKey] = [];
    }

    expensesByDate[dateKey].push({
      id: row.id,
      date: dateKey,
      type: normalizeType(row.type),
      category: (row.detail || row.category || '').toString().trim(),
      parentCategory: (row.category || '').toString().trim(),
      detail: (row.detail || '').toString().trim(),
      amount: Number(row.amount || 0),
      notes: row.notes || '',
      status: row.status || 'ACTIVE'
    });
  }

  return { success: true, expensesByDate };
}

async function getExpensesByYear(supabase: ReturnType<typeof createClient>, payload: Payload) {
  const year = Number(payload.year);
  if (!year) return { success: false, message: 'Missing year' };

  const startDate = `${year}-01-01`;
  const endDate   = `${year}-12-31`;

  const { data, error } = await supabase
    .from('transactions')
    .select('id, entry_date, type, category, detail, amount, notes, created_at, status')
    .neq('status', 'DELETED')
    .gte('entry_date', startDate)
    .lte('entry_date', endDate)
    .order('entry_date', { ascending: true })
    .order('created_at', { ascending: true });

  if (error) throw error;

  // Group by YYYY-MM
  const expensesByMonth: Record<string, unknown[]> = {};
  for (const row of data || []) {
    const dateKey = formatDateKey(row.entry_date);
    if (!dateKey) continue;
    const monthKey = dateKey.substring(0, 7); // 'YYYY-MM'
    if (!expensesByMonth[monthKey]) expensesByMonth[monthKey] = [];
    expensesByMonth[monthKey].push({
      id: row.id,
      date: dateKey,
      type: normalizeType(row.type),
      category: (row.detail || row.category || '').toString().trim(),
      parentCategory: (row.category || '').toString().trim(),
      detail: (row.detail || '').toString().trim(),
      amount: Number(row.amount || 0),
      notes: row.notes || '',
      status: row.status || 'ACTIVE'
    });
  }

  return { success: true, expensesByMonth };
}

async function getDashboardData(supabase: ReturnType<typeof createClient>, payload: Payload) {
  const [categoriesResult, budgetResult, expensesResult] = await Promise.all([
    getCategories(supabase),
    getMonthlyBudget(supabase),
    getExpensesByMonth(supabase, payload)
  ]);

  return {
    success: true,
    categories: categoriesResult.categories,
    categoryGroups: categoriesResult.categoryGroups || {},
    budget: budgetResult.budget,
    expensesByDate: expensesResult.expensesByDate || {}
  };
}

async function saveExpenses(supabase: ReturnType<typeof createClient>, payload: Payload, userEmail: string) {
  const dateOf = (expense: { date?: string }) => expense.date || payload.date || '';
  const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (!Array.isArray(payload.expenses) || !payload.expenses.every((expense) => isDate(dateOf(expense)))) {
    return { success: false, message: 'Missing required fields: date and expenses array' };
  }

  const rows = (payload.expenses || [])
    .filter((expense) => expense.category && Number(expense.amount) > 0)
    .map((expense) => ({
      id: isValidTxnId(expense.id) ? expense.id : generateTxnId(),
      entry_date: dateOf(expense),
      type: normalizeType(expense.type || 'Expense'),
      category: (expense.category || '').toString().trim(),
      detail: (expense.detail || '').toString().trim() || null,
      amount: Number(expense.amount || 0),
      notes: (expense.notes || '').toString(),
      created_by_email: userEmail,
      status: 'ACTIVE'
    }));

  if (!rows.length) {
    return { success: false, message: 'No valid expenses to save' };
  }

  const { error } = await supabase
    .from('transactions')
    .upsert(rows, { onConflict: 'id', ignoreDuplicates: true });
  if (error) throw error;

  return {
    success: true,
    message: `Saved ${rows.length} expenses`,
    count: rows.length,
    savedExpenses: rows
  };
}

async function saveBudget(supabase: ReturnType<typeof createClient>, payload: Payload) {
  const budgets = Array.isArray(payload.budgets) ? payload.budgets : [];

  const normalizeBudgetLabel = (value: unknown) => (value || '').toString().trim().toLowerCase();

  for (const budget of budgets) {
    const incomingCategory = (budget.category || '').toString().trim();
    if (!incomingCategory) continue;

    const monthlyBudget = Number(budget.monthlyBudget || 0);
    const yearlyBudget = Number(budget.yearlyBudget || monthlyBudget * 12);
    const budgetType = (budget.type || '').toString().trim();
    const incomingLabel = normalizeBudgetLabel(incomingCategory);

    // Look up the row by either detail or category, scoped by type
    let query = supabase
      .from('category_master')
      .select('id, category, detail')
      .eq('active', true);
    if (budgetType) query = query.ilike('type', budgetType);
    const { data: existingRows, error: lookupError } = await query;
    if (lookupError) throw lookupError;

    // The sub-category's own name wins, so "Food" never picks another row of the Food category
    const existing = (existingRows || []).find((row) => normalizeBudgetLabel(row.detail) === incomingLabel)
      || (existingRows || []).find((row) => !normalizeBudgetLabel(row.detail) && normalizeBudgetLabel(row.category) === incomingLabel);

    if (existing?.id) {
      const { error: updateError } = await supabase
        .from('category_master')
        .update({
          budget_monthly: monthlyBudget,
          budget_yearly: yearlyBudget,
          updated_at: new Date().toISOString()
        })
        .eq('id', existing.id);

      if (updateError) throw updateError;
    }
  }

  return { success: true, message: 'Budgets saved successfully' };
}

async function deleteExpense(supabase: ReturnType<typeof createClient>, payload: Payload) {
  if (!payload.id) {
    return { success: false, message: 'Missing expense id' };
  }

  const { error } = await supabase
    .from('transactions')
    .update({ status: 'DELETED', updated_at: new Date().toISOString() })
    .eq('id', payload.id);

  if (error) throw error;

  return { success: true, message: 'Expense deleted' };
}

async function updateExpense(supabase: ReturnType<typeof createClient>, payload: Payload) {
  if (!payload.id) {
    return { success: false, message: 'Missing expense id' };
  }

  const updateData: Record<string, unknown> = {
    updated_at: new Date().toISOString()
  };

  if (payload.amount !== undefined && !(Number(payload.amount) > 0)) {
    return { success: false, message: 'The amount must be more than zero' };
  }

  if (payload.date) updateData.entry_date = payload.date;
  if (payload.type) updateData.type = normalizeType(payload.type);
  if (payload.category) updateData.category = payload.category;
  if (payload.detail !== undefined) updateData.detail = payload.detail || null;
  if (payload.amount !== undefined) updateData.amount = Number(payload.amount);
  if (payload.notes !== undefined) updateData.notes = payload.notes || '';

  const { error } = await supabase
    .from('transactions')
    .update(updateData)
    .eq('id', payload.id);

  if (error) throw error;

  return { success: true, message: 'Expense updated' };
}

async function getAllowedUsersList(supabase: ReturnType<typeof createClient>) {
  const { data, error } = await supabase
    .from('allowed_users')
    .select('email')
    .eq('active', true)
    .order('email', { ascending: true });

  if (error) throw error;

  return {
    success: true,
    allowedUsers: (data || []).map((row) => row.email)
  };
}

async function setAllowedUsersList(supabase: ReturnType<typeof createClient>, payload: Payload) {
  const incoming = Array.isArray((payload as Record<string, unknown>).allowedUsers)
    ? ((payload as Record<string, unknown>).allowedUsers as string[])
    : [];

  const emails = incoming
    .map((value) => (value || '').toString().trim().toLowerCase())
    .filter(Boolean);

  if (!emails.length) {
    return { success: false, message: 'No allowed users provided' };
  }

  // Add new people as 'user', then switch everyone on without changing existing roles.
  const now = new Date().toISOString();
  const newRows = emails.map((email) => ({ email, role: 'user', active: true, updated_at: now }));
  const { error: insertError } = await supabase
    .from('allowed_users')
    .upsert(newRows, { onConflict: 'email', ignoreDuplicates: true });
  if (insertError) throw insertError;

  const { error } = await supabase
    .from('allowed_users')
    .update({ active: true, updated_at: now })
    .in('email', emails);
  if (error) throw error;

  return {
    success: true,
    allowedUsers: emails
  };
}

serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get('EXPENSE_PROJECT_URL');
  const supabaseServiceRoleKey = Deno.env.get('EXPENSE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !supabaseServiceRoleKey) {
    return jsonResponse({ success: false, message: 'Missing Supabase environment configuration' }, 500);
  }

  const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false
    }
  });

  let payload: Payload = {};
  try {
    payload = (await request.json()) as Payload;
  } catch {
    return jsonResponse({ success: false, message: 'Invalid JSON payload' }, 400);
  }

  let userEmail: string | null;
  let user: { email: string; role: string } | null;
  try {
    userEmail = await getVerifiedEmail(request, supabaseServiceRoleKey);
    user = userEmail ? await getAllowedUser(supabase, userEmail) : null;
  } catch (error) {
    console.error('sign-in check failed', error);
    return jsonResponse({ success: false, message: 'Could not check your sign-in. Please try again.' }, 503);
  }

  if (!userEmail) {
    return jsonResponse({ success: false, error: 'UNAUTHORIZED', message: 'Please sign in again.' }, 401);
  }

  if (!user) {
    return jsonResponse({ success: false, error: 'UNAUTHORIZED', message: 'This account does not have access.' }, 401);
  }

  try {
    switch (payload.action) {
      case 'startSession':
        return jsonResponse({
          success: true,
          sessionToken: await createSessionToken(userEmail, supabaseServiceRoleKey)
        });
      case 'getCategories':
        return jsonResponse(await getCategories(supabase));
      case 'getBudgets':
        return jsonResponse(payload.year
          ? await getYearBudgets(supabase, Number(payload.year))
          : await getBudgets(supabase));
      case 'getMonthlyBudget':
        return jsonResponse(await getMonthlyBudget(supabase));
      case 'getDashboardData':
        return jsonResponse(await getDashboardData(supabase, payload));
      case 'getExpensesByMonth':
        return jsonResponse(await getExpensesByMonth(supabase, payload));
      case 'getExpensesByYear':
        return jsonResponse(await getExpensesByYear(supabase, payload));
      case 'saveExpenses':
        return jsonResponse(await saveExpenses(supabase, payload, userEmail));
      case 'saveBudget':
        return jsonResponse(Array.isArray(payload.changes)
          ? await saveYearBudgets(supabase, payload)
          : await saveBudget(supabase, payload));
      case 'setPaidYearly':
        return jsonResponse(await setPaidYearly(supabase, payload));
      case 'deleteExpense':
        return jsonResponse(await deleteExpense(supabase, payload));
      case 'updateExpense':
        return jsonResponse(await updateExpense(supabase, payload));
      case 'getAllowedUsers':
        return jsonResponse(await getAllowedUsersList(supabase));
      case 'setAllowedUsers':
        if (user.role !== 'admin') {
          return jsonResponse({ success: false, message: 'Only an admin can change who has access' }, 403);
        }
        return jsonResponse(await setAllowedUsersList(supabase, payload));
      default:
        return jsonResponse({ success: false, message: `Unknown action: ${payload.action || 'undefined'}` }, 400);
    }
  } catch (error) {
    console.error('expense-api error', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return jsonResponse({ success: false, message }, 500);
  }
});
