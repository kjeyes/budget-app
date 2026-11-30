/*
 * The budget server (a Cloudflare Worker).
 * - Serves the website (built files embedded in site.generated.ts)
 * - /api/* : login, your data, bank sync, budget, and the widget summary
 * - Runs a SimpleFIN sync on a schedule (see "triggers" in wrangler.jsonc)
 */
import { parseTransactionsCsv } from '../shared/csv';
import { merchantKey } from '../shared/categorize';
import { BASE_GROUPS, configureCategories, SPECIAL_CATEGORIES, type CategoryDef } from '../shared/categories';
import { computeInsight } from '../shared/insights';
import { addDays, daysBetween, payPeriods, periodLabel } from '../shared/payperiod';
import { detectPaymentPlans, planPaymentsBetween } from '../shared/paymentplans';
import { categoryLabel, classify } from '../shared/rules';
import { dateInZone, monthLabel, summarizeMonth } from '../shared/summary';
import { SimpleFinError } from '../shared/simplefin';
import { hashPassword, randomToken, safeEqual, sha256, verifyPassword } from './security';
import {
  allTransactions,
  balanceHistory,
  bankAccounts,
  categoryRules,
  deleteAllTransactions,
  getSetting,
  insertTransactions,
  monthTransactions,
  saveCategoryRule,
  setSetting,
  setTransactionCategory,
} from './store';
import { SITE } from './site.generated';
import { connect, disconnect, isConnected, KEYS, syncNow, timeZoneOf } from './sync';

const SESSION_DAYS = 180;
const MAX_FAILURES_PER_HOUR = 10;
const MIN_PASSWORD_LENGTH = 10;

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return serveSite(url);
    try {
      return await handleApi(request, env, url);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      if (e instanceof SimpleFinError) return json({ error: e.message }, 502);
      console.error(e);
      return json({ error: 'Something went wrong on the server. Try again.' }, 500);
    }
  },

  async scheduled(_controller, env, ctx): Promise<void> {
    ctx.waitUntil(
      (async () => {
        await loadCategories(env.DB);
        if (await isConnected(env.DB)) await syncNow(env);
      })().catch((e) => console.error('Scheduled sync failed:', e))
    );
  },
} satisfies ExportedHandler<Env>;

class HttpError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  const db = env.DB;
  const route = `${request.method} ${url.pathname}`;
  await loadCategories(db);

  // Blocks other websites from making changes on your behalf (they can't send this header).
  if (request.method !== 'GET' && request.headers.get('X-Budget') !== '1') {
    throw new HttpError(403, 'Missing request header.');
  }

  /* ---------- no login needed ---------- */

  if (route === 'GET /api/widget') return widgetSummary(request, env);

  if (route === 'GET /api/session') {
    return json({ loggedIn: await isLoggedIn(request, db), needsSetup: !(await getSetting(db, 'password_hash')) });
  }

  if (route === 'POST /api/setup') {
    const body = await readJson<{ code?: string; password?: string; timeZone?: string }>(request);
    if (await getSetting(db, 'password_hash')) throw new HttpError(400, 'A password is already set. Log in instead.');
    await checkRateLimit(db);
    if (!env.SETUP_CODE || !safeEqual(body.code ?? '', env.SETUP_CODE)) {
      await recordFailure(db);
      throw new HttpError(401, 'That setup code is wrong.');
    }
    const password = body.password ?? '';
    if (password.length < MIN_PASSWORD_LENGTH) {
      throw new HttpError(400, `Use at least ${MIN_PASSWORD_LENGTH} characters for your password.`);
    }
    await setSetting(db, 'password_hash', await hashPassword(password));
    await saveTimeZone(db, body.timeZone);
    return startSession(db);
  }

  if (route === 'POST /api/login') {
    const body = await readJson<{ password?: string; timeZone?: string }>(request);
    await checkRateLimit(db);
    const stored = await getSetting(db, 'password_hash');
    if (!stored || !(await verifyPassword(body.password ?? '', stored))) {
      await recordFailure(db);
      throw new HttpError(401, 'Wrong password.');
    }
    await saveTimeZone(db, body.timeZone);
    return startSession(db);
  }

  if (route === 'POST /api/logout') {
    const token = sessionToken(request);
    if (token) await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
    return json({ ok: true }, 200, { 'Set-Cookie': cookie('', 0) });
  }

  /* ---------- everything below needs you to be logged in ---------- */

  if (!(await isLoggedIn(request, db))) throw new HttpError(401, 'Please log in.');

  switch (route) {
    case 'GET /api/data':
      return json({
        transactions: await allTransactions(db),
        accounts: await bankAccounts(db),
        balanceHistory: await balanceHistory(db),
        lastSyncAt: await getSetting(db, KEYS.lastSyncAt),
        syncWarnings: JSON.parse((await getSetting(db, KEYS.warnings)) ?? '[]'),
        bankConnected: await isConnected(db),
        planOverrides: JSON.parse((await getSetting(db, 'plan_overrides')) ?? '{}'),
        hiddenNudges: JSON.parse((await getSetting(db, 'hidden_nudges')) ?? '{}'),
        showHeadsUp: (await getSetting(db, 'show_heads_up')) === 'on', // off unless you turn it on in Settings
        goals: JSON.parse((await getSetting(db, 'goals')) ?? '[]'),
        billOverrides: JSON.parse((await getSetting(db, 'bill_overrides')) ?? '{}'),
        categories: JSON.parse((await getSetting(db, 'categories')) ?? 'null'),
        dismissedSuggestions: JSON.parse((await getSetting(db, 'dismissed_suggestions')) ?? '[]'),
        timeZone: await timeZoneOf(db),
      });

    case 'POST /api/import': {
      const { csv } = await readJson<{ csv?: string }>(request);
      const result = parseTransactionsCsv(csv ?? '');
      if (result.error) throw new HttpError(400, result.error);
      const syncStart = await getSetting(db, KEYS.syncStart);
      const rows = syncStart ? result.transactions.filter((t) => t.date < syncStart) : result.transactions;
      const rules = await categoryRules(db);
      for (const t of rows) {
        const rule = rules.get(merchantKey(t.merchant));
        if (rule) {
          t.category = rule;
          t.userCategory = true;
        }
      }
      const added = await insertTransactions(db, rows);
      return json({
        added,
        alreadyImported: rows.length - added,
        coveredBySync: result.transactions.length - rows.length,
        syncStart,
        badRows: result.badRows,
      });
    }

    case 'POST /api/category': {
      const { id, merchant, category, applyToAll } = await readJson<{
        id?: string;
        merchant?: string;
        category?: string;
        applyToAll?: boolean;
      }>(request);
      if (!category || !/^[a-z_]{2,40}$/.test(category)) throw new HttpError(400, 'Invalid category.');
      if (applyToAll && merchant) await saveCategoryRule(db, merchant, category);
      else if (id) await setTransactionCategory(db, id, category);
      else throw new HttpError(400, 'Nothing to change.');
      return json({ ok: true });
    }

    case 'PUT /api/categories': {
      // Your full category list (add, rename, Need/Want)
      const { categories } = await readJson<{ categories?: unknown }>(request);
      await setSetting(db, 'categories', JSON.stringify(cleanCategories(categories)));
      return json({ ok: true });
    }

    case 'POST /api/categories/delete': {
      // Delete a category: its purchases, merchant rules and budget move to another category.
      const body = await readJson<{ key?: string; moveTo?: string; categories?: unknown }>(request);
      const from = body.key ?? '';
      const to = body.moveTo ?? '';
      if (!/^[a-z_]{2,40}$/.test(from) || !/^[a-z_]{2,40}$/.test(to) || from === to || SPECIAL_CATEGORIES.has(from)) {
        throw new HttpError(400, 'Pick a different category to move these purchases to.');
      }
      const list = cleanCategories(body.categories).filter((c) => c.key !== from);
      if (!list.some((c) => c.key === to) && !SPECIAL_CATEGORIES.has(to) && !BASE_GROUPS.includes(to)) throw new HttpError(400, 'That category doesn’t exist.');

      const txs = await allTransactions(db);
      const moving = txs.filter((t) => t.category === from || (classify(t).kind === 'spending' && classify(t).category === from));
      const upd = db.prepare('UPDATE transactions SET category = ?, user_category = 1 WHERE id = ?');
      for (let i = 0; i < moving.length; i += 100) await db.batch(moving.slice(i, i + 100).map((t) => upd.bind(to, t.id)));
      // Future purchases from the same merchants go to the new category too
      const rule = db.prepare(
        'INSERT INTO category_rules (merchant_key, category) VALUES (?, ?) ON CONFLICT(merchant_key) DO UPDATE SET category = excluded.category'
      );
      const keys = [...new Set(moving.map((t) => merchantKey(t.merchant)).filter(Boolean))];
      for (let i = 0; i < keys.length; i += 100) await db.batch(keys.slice(i, i + 100).map((k) => rule.bind(k, to)));
      await db.prepare('UPDATE category_rules SET category = ? WHERE category = ?').bind(to, from).run();
      await setSetting(db, 'categories', JSON.stringify(list));
      return json({ ok: true, moved: moving.length });
    }

    case 'POST /api/suggestions/accept': {
      // Make (or reuse) one of your categories and put these merchants in it, now and in future
      const body = await readJson<{ key?: string; name?: string; kind?: string; merchants?: string[] }>(request);
      const key = body.key ?? '';
      const name = (body.name ?? '').trim().slice(0, 40);
      if (!/^[a-z_]{2,40}$/.test(key) || !name || SPECIAL_CATEGORIES.has(key)) throw new HttpError(400, 'Invalid category.');
      const list = cleanCategories(JSON.parse((await getSetting(db, 'categories')) ?? '[]'));
      if (!list.some((c) => c.key === key)) list.push({ key, name, kind: body.kind === 'need' ? 'need' : 'want', sub: true });
      await setSetting(db, 'categories', JSON.stringify(list));
      await loadCategories(db);
      for (const m of (body.merchants ?? []).slice(0, 50)) await saveCategoryRule(db, String(m), key);
      return json({ ok: true });
    }

    case 'POST /api/suggestions/apply': {
      // Your answers from reviewing a suggestion
      const body = await readJson<{
        key?: string;
        name?: string;
        kind?: string;
        allFrom?: string[];
        transactionIds?: string[];
        skipMerchants?: string[];
      }>(request);
      const key = body.key ?? '';
      const name = (body.name ?? '').trim().slice(0, 40);
      if (!/^[a-z_]{2,40}$/.test(key) || !name || SPECIAL_CATEGORIES.has(key)) throw new HttpError(400, 'Invalid category.');
      const ids = (body.transactionIds ?? []).slice(0, 500);
      const all = (body.allFrom ?? []).slice(0, 50);
      if (ids.length || all.length) {
        const list = cleanCategories(JSON.parse((await getSetting(db, 'categories')) ?? '[]'));
        if (!list.some((c) => c.key === key)) list.push({ key, name, kind: body.kind === 'need' ? 'need' : 'want', sub: true });
        await setSetting(db, 'categories', JSON.stringify(list));
        await loadCategories(db);
      }
      for (const m of all) await saveCategoryRule(db, String(m), key); // all purchases from this place, now and in future
      const upd = db.prepare('UPDATE transactions SET category = ?, user_category = 1 WHERE id = ?');
      for (let i = 0; i < ids.length; i += 100) await db.batch(ids.slice(i, i + 100).map((id) => upd.bind(key, String(id))));
      // Places you looked at but didn't move entirely: don't suggest them for this category again
      const dismissed = JSON.parse((await getSetting(db, 'dismissed_suggestions')) ?? '[]') as string[];
      for (const m of (body.skipMerchants ?? []).slice(0, 100)) {
        const entry = `${key}:${merchantKey(String(m))}`;
        if (!dismissed.includes(entry)) dismissed.push(entry);
      }
      await setSetting(db, 'dismissed_suggestions', JSON.stringify(dismissed.slice(-2000)));
      return json({ ok: true });
    }

    case 'POST /api/suggestions/dismiss': {
      const { id } = await readJson<{ id?: string }>(request);
      const list = JSON.parse((await getSetting(db, 'dismissed_suggestions')) ?? '[]') as string[];
      if (id && /^[a-z_]{2,40}(:[a-z ]{1,80})?$/.test(id) && !list.includes(id)) list.push(id);
      await setSetting(db, 'dismissed_suggestions', JSON.stringify(list));
      return json({ ok: true });
    }

    case 'POST /api/bill': {
      // Your correction for one merchant: is it a bill? (null = let the app decide)
      const { merchant, isBill } = await readJson<{ merchant?: string; isBill?: boolean | null }>(request);
      const key = merchantKey(merchant ?? '');
      if (!key) throw new HttpError(400, 'Missing merchant.');
      const overrides = JSON.parse((await getSetting(db, 'bill_overrides')) ?? '{}') as Record<string, boolean>;
      if (isBill === true || isBill === false) overrides[key] = isBill;
      else delete overrides[key];
      await setSetting(db, 'bill_overrides', JSON.stringify(overrides));
      return json({ ok: true });
    }

    case 'POST /api/plan': {
      // Your correction to a payment plan: finished, or how many payments are left
      const { id, done, left } = await readJson<{ id?: string; done?: boolean | null; left?: number | null }>(request);
      if (!id || id.length > 120) throw new HttpError(400, 'Invalid plan.');
      const all = JSON.parse((await getSetting(db, 'plan_overrides')) ?? '{}') as Record<string, { done?: boolean; left?: number }>;
      const o = { ...(all[id] ?? {}) };
      if (done === null) delete o.done;
      else if (typeof done === 'boolean') o.done = done;
      if (left === null) delete o.left;
      else if (Number.isInteger(left) && (left as number) >= 0 && (left as number) <= 24) o.left = left as number;
      if (Object.keys(o).length) all[id] = o;
      else delete all[id];
      await setSetting(db, 'plan_overrides', JSON.stringify(all));
      return json({ ok: true });
    }

    case 'POST /api/goals/save': {
      // Add or change one of your goals
      const { goal } = await readJson<{ goal?: Record<string, unknown> }>(request);
      const g = cleanGoal(goal);
      const goals = JSON.parse((await getSetting(db, 'goals')) ?? '[]') as { id: string }[];
      const i = goals.findIndex((x) => x.id === g.id);
      if (i >= 0) goals[i] = g;
      else goals.push(g);
      await setSetting(db, 'goals', JSON.stringify(goals.slice(-50)));
      return json({ ok: true });
    }

    case 'POST /api/goals/delete': {
      const { id } = await readJson<{ id?: string }>(request);
      const goals = JSON.parse((await getSetting(db, 'goals')) ?? '[]') as { id: string }[];
      await setSetting(db, 'goals', JSON.stringify(goals.filter((x) => x.id !== id)));
      return json({ ok: true });
    }

    case 'POST /api/prefs': {
      // Settings toggles
      const { showHeadsUp } = await readJson<{ showHeadsUp?: boolean }>(request);
      if (typeof showHeadsUp === 'boolean') await setSetting(db, 'show_heads_up', showHeadsUp ? 'on' : 'off');
      return json({ ok: true });
    }

    case 'POST /api/nudge/hide': {
      // "Got it": hide a heads-up until a date
      const { id, until } = await readJson<{ id?: string; until?: string }>(request);
      if (!id || id.length > 120 || !/^\d{4}-\d{2}-\d{2}$/.test(until ?? '')) throw new HttpError(400, 'Invalid.');
      const hidden = JSON.parse((await getSetting(db, 'hidden_nudges')) ?? '{}') as Record<string, string>;
      const today = dateInZone(new Date(), await timeZoneOf(db));
      for (const [k, v] of Object.entries(hidden)) if (v < today) delete hidden[k]; // tidy up old ones
      hidden[id] = until!;
      await setSetting(db, 'hidden_nudges', JSON.stringify(hidden));
      return json({ ok: true });
    }

    case 'GET /api/bank':
      return json({
        connected: await isConnected(db),
        lastSyncAt: await getSetting(db, KEYS.lastSyncAt),
        syncStart: await getSetting(db, KEYS.syncStart),
        warnings: JSON.parse((await getSetting(db, KEYS.warnings)) ?? '[]'),
        accounts: await bankAccounts(db),
        widgetSetUp: (await getSetting(db, 'widget_token_hash')) !== null,
      });

    case 'POST /api/bank/connect': {
      const { setupToken } = await readJson<{ setupToken?: string }>(request);
      return json(await connect(env, setupToken ?? ''));
    }

    case 'POST /api/bank/sync':
      return json(await syncNow(env));

    case 'POST /api/bank/disconnect':
      await disconnect(db);
      return json({ ok: true });

    case 'POST /api/widget-token': {
      // Shown once; only a hash is stored. Making a new one stops the old one working.
      const token = randomToken(24);
      await setSetting(db, 'widget_token_hash', await sha256(token));
      return json({ token });
    }

    case 'DELETE /api/transactions':
      await deleteAllTransactions(db);
      await setSetting(db, KEYS.lastSyncDate, null); // next sync downloads the full history again
      return json({ ok: true });
  }

  throw new HttpError(404, 'Not found.');
}

/* ---------- website files ---------- */

const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

function serveSite(url: URL): Response {
  // Any page that isn't a file gets the app (it handles #/month, #/budget… itself).
  const file = SITE[url.pathname] ?? SITE['/index.html'];
  const bytes = Uint8Array.from(atob(file.body), (c) => c.charCodeAt(0));
  const hashed = url.pathname.startsWith('/assets/'); // file names change when content changes
  return new Response(bytes, {
    headers: {
      'Content-Type': file.type,
      'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
      ...SECURITY_HEADERS,
    },
  });
}

/* ---------- widget ---------- */

/** What the Home Screen widget shows. Needs the widget token (read-only, summary only). */
async function widgetSummary(request: Request, env: Env): Promise<Response> {
  const db = env.DB;
  const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const stored = await getSetting(db, 'widget_token_hash');
  if (!token || !stored || !safeEqual(await sha256(token), stored)) {
    throw new HttpError(401, 'Widget token is wrong. Set up the widget again on the website.');
  }

  const tz = await timeZoneOf(db);
  const today = dateInZone(new Date(), tz);
  const month = today.slice(0, 7);
  const all = await allTransactions(db);
  const [y, m, d] = today.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();

  // Same as the website's Home: the current pay period if paychecks are known, else the month
  const periods = payPeriods(all, today);
  const period = periods.length ? periods[periods.length - 1] : null;
  const start = period ? period.start : `${month}-01`;
  const end = period ? period.end : `${month}-${String(daysInMonth).padStart(2, '0')}`;
  const plans = detectPaymentPlans(all, today, period ? addDays(period.end, 1) : null, JSON.parse((await getSetting(db, 'plan_overrides')) ?? '{}'));
  const insight = computeInsight({
    transactions: all,
    start,
    end,
    today,
    billOverrides: JSON.parse((await getSetting(db, 'bill_overrides')) ?? '{}'),
    payPeriod: !!period,
    planPayments: planPaymentsBetween(plans, today, end),
  });
  const summary = summarizeMonth(all.filter((t) => t.date >= start && t.date <= today));
  const nudge = insight.nudges.find((n) => n.tone === 'alert') ?? insight.nudges[0] ?? null;

  return json({
    month,
    monthLabel: monthLabel(month),
    title: period ? 'This paycheck' : monthLabel(month).split(' ')[0],
    periodLabel: period ? periodLabel(period) : null,
    daysToPayday: period ? daysBetween(today, period.end) + 1 : null,
    leftCents: insight.leftCents,
    inCents: insight.inCents,
    spentCents: insight.spentCents,
    billsDueCents: insight.billsDueCents,
    perDayCents: insight.perDayCents,
    nudge: nudge ? { tone: nudge.tone, text: nudge.text } : null,
    topCategories: summary.byCategory.slice(0, 3).map((c) => ({ category: c.category, name: categoryLabel(c.category), spentCents: c.cents })),
    // Older widget scripts read these
    incomeCents: insight.inCents,
    budgetCents: null,
    safeToSpendCents: null,
    dayOfMonth: d,
    daysInMonth,
    lastSyncAt: await getSetting(db, KEYS.lastSyncAt),
    generatedAt: new Date().toISOString(),
  });
}

/* ---------- sessions & login ---------- */

function sessionToken(request: Request): string | null {
  const m = (request.headers.get('Cookie') ?? '').match(/(?:^|;\s*)session=([A-Za-z0-9_-]+)/);
  return m ? m[1] : null;
}

async function isLoggedIn(request: Request, db: D1Database): Promise<boolean> {
  const token = sessionToken(request);
  if (!token) return false;
  const row = await db
    .prepare('SELECT expires_at FROM sessions WHERE token_hash = ?')
    .bind(await sha256(token))
    .first<{ expires_at: number }>();
  return !!row && row.expires_at > Date.now();
}

async function startSession(db: D1Database): Promise<Response> {
  const token = randomToken();
  const maxAge = SESSION_DAYS * 86400;
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(Date.now()),
    db.prepare('INSERT INTO sessions (token_hash, expires_at) VALUES (?, ?)').bind(await sha256(token), Date.now() + maxAge * 1000),
  ]);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie(token, maxAge) });
}

function cookie(value: string, maxAge: number): string {
  return `session=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`;
}

async function checkRateLimit(db: D1Database): Promise<void> {
  const hourAgo = Date.now() - 3600_000;
  await db.prepare('DELETE FROM login_failures WHERE at < ?').bind(hourAgo).run();
  const r = await db.prepare('SELECT COUNT(*) AS n FROM login_failures').first<{ n: number }>();
  if ((r?.n ?? 0) >= MAX_FAILURES_PER_HOUR) {
    throw new HttpError(429, 'Too many wrong attempts. Wait an hour and try again.');
  }
}

async function recordFailure(db: D1Database): Promise<void> {
  await db.prepare('INSERT INTO login_failures (at) VALUES (?)').bind(Date.now()).run();
}

async function saveTimeZone(db: D1Database, timeZone: string | undefined): Promise<void> {
  if (!timeZone) return;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }); // throws if not a real time zone
    await setSetting(db, KEYS.timeZone, timeZone);
  } catch {
    // ignore unknown time zones
  }
}

/* ---------- helpers ---------- */

/** Keeps only the known goal fields, with sensible limits. */
function cleanGoal(input: Record<string, unknown> | undefined) {
  if (!input || typeof input !== 'object') throw new HttpError(400, 'Invalid goal.');
  const str = (v: unknown, max = 80) => (typeof v === 'string' ? v.trim().slice(0, max) : undefined);
  const cents = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < 100_000_000 ? (v as number) : undefined);
  const date = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
  const type = ['payoff', 'save', 'spend'].includes(input.type as string) ? (input.type as string) : null;
  const id = str(input.id, 40);
  const name = str(input.name, 60);
  if (!type || !id || !/^[a-z0-9-]+$/.test(id) || !name) throw new HttpError(400, 'Invalid goal.');
  return {
    id,
    type,
    name,
    accountId: str(input.accountId, 100),
    startCents: cents(input.startCents),
    targetCents: cents(input.targetCents),
    targetDate: date(input.targetDate),
    bucket: typeof input.bucket === 'string' && /^[a-z_]{2,40}$/.test(input.bucket) ? input.bucket : undefined,
    per: input.per === 'month' ? 'month' : 'period',
    createdOn: date(input.createdOn) ?? new Date().toISOString().slice(0, 10),
    doneOn: date(input.doneOn),
  };
}

/** Loads your saved category names and Need/Want choices for this request. */
async function loadCategories(db: D1Database): Promise<void> {
  configureCategories(JSON.parse((await getSetting(db, 'categories')) ?? 'null'));
}

function cleanCategories(input: unknown): CategoryDef[] {
  if (!Array.isArray(input)) throw new HttpError(400, 'Invalid categories.');
  const seen = new Set<string>();
  const out: CategoryDef[] = [];
  for (const c of input.slice(0, 100)) {
    const key = typeof c?.key === 'string' ? c.key : '';
    const name = typeof c?.name === 'string' ? c.name.trim().slice(0, 40) : '';
    if (!/^[a-z_]{2,40}$/.test(key) || !name || seen.has(key) || SPECIAL_CATEGORIES.has(key)) continue;
    seen.add(key);
    out.push({ key, name, kind: c.kind === 'need' ? 'need' : 'want', ...(c.sub === true ? { sub: true } : c.sub === false ? { sub: false } : {}) });
  }
  return out;
}

/** The plan you picked (shown on This Month). Only known fields are kept. */
function cleanPlan(plan: unknown): string | null {
  if (!plan || typeof plan !== 'object') return null;
  const p = plan as Record<string, unknown>;
  const id = ['fifty', 'ahead', 'balanced', 'custom'].includes(p.id as string) ? p.id : null;
  if (!id) return null;
  const cents = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < 100_000_000 ? v : 0);
  return JSON.stringify({
    id,
    focus: p.focus === 'savings' ? 'savings' : 'debt',
    savingsCents: cents(p.savingsCents),
    debtPaymentCents: cents(p.debtPaymentCents),
  });
}

async function readJson<T>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    throw new HttpError(400, 'Invalid request.');
  }
}

function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  });
}
