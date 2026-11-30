/*
 * The budget server (a Cloudflare Worker).
 * - Serves the website (built files embedded in site.generated.ts)
 * - /api/* : login, your data, bank sync, budget, and the widget summary
 * - Runs a SimpleFIN sync on a schedule (see "triggers" in wrangler.jsonc)
 */
import { parseTransactionsCsv } from '../shared/csv';
import { merchantKey } from '../shared/categorize';
import { computeOnTrack } from '../shared/ontrack';
import { classify } from '../shared/rules';
import { dateInZone, monthLabel, summarizeMonth } from '../shared/summary';
import { SimpleFinError } from '../shared/simplefin';
import { hashPassword, randomToken, safeEqual, sha256, verifyPassword } from './security';
import {
  allTransactions,
  bankAccounts,
  categoryRules,
  deleteAllTransactions,
  getBudgets,
  getSetting,
  insertTransactions,
  monthTransactions,
  saveBudgets,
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
        budgets: await getBudgets(db),
        plan: JSON.parse((await getSetting(db, 'budget_plan')) ?? 'null'),
        billOverrides: JSON.parse((await getSetting(db, 'bill_overrides')) ?? '{}'),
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

    case 'PUT /api/budgets': {
      const { budgets, plan } = await readJson<{ budgets?: Record<string, number>; plan?: unknown }>(request);
      if (!budgets || typeof budgets !== 'object') throw new HttpError(400, 'Invalid budget.');
      const clean: Record<string, number> = {};
      for (const [cat, cents] of Object.entries(budgets)) {
        if (/^[a-z_]{2,40}$/.test(cat) && Number.isInteger(cents) && cents >= 0 && cents < 100_000_000) clean[cat] = cents;
      }
      await saveBudgets(db, clean);
      await setSetting(db, 'budget_plan', cleanPlan(plan));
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
  const txs = await monthTransactions(db, month);
  const summary = summarizeMonth(txs);
  const budgets = await getBudgets(db);
  const budgetCents = Object.values(budgets).reduce((s, c) => s + c, 0);
  const [y, m, d] = today.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();

  // Biggest categories this month, with their budgets
  const top = summary.byCategory.slice(0, 3).map((c) => ({
    category: c.category,
    spentCents: c.cents,
    budgetCents: budgets[c.category] ?? null,
  }));

  const plan = JSON.parse((await getSetting(db, 'budget_plan')) ?? 'null') as {
    savingsCents?: number;
    debtPaymentCents?: number;
  } | null;
  const onTrack =
    budgetCents > 0
      ? computeOnTrack({
          budgets,
          monthTransactions: txs,
          allTransactions: await allTransactions(db),
          savingsGoalCents: plan?.savingsCents ?? 0,
          debtGoalCents: plan?.debtPaymentCents ?? 0,
          today,
        })
      : null;

  return json({
    month,
    monthLabel: monthLabel(month),
    safeToSpendCents: onTrack?.wantsCanSpendCents ?? null,
    perDayCents: onTrack?.perDayCents ?? null,
    overspentCount: onTrack?.overspent.length ?? 0,
    spentCents: summary.spentCents,
    incomeCents: summary.incomeCents,
    budgetCents: budgetCents > 0 ? budgetCents : null,
    leftCents: budgetCents > 0 ? budgetCents - summary.spentCents : null,
    dayOfMonth: d,
    daysInMonth,
    topCategories: top,
    counted: txs.filter((t) => classify(t).kind === 'spending').length,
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
