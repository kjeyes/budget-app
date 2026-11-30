/**
 * The Scriptable widget script, with your website address and widget key filled in.
 * The widget only asks the server for a summary (spent, budget, left) — it never handles transactions.
 */
export function widgetScript(server: string, token: string): string {
  return `// Budget widget for Scriptable — made by your budget website.
// It shows this month's spending vs. your budget. Refreshes about every 30 minutes.
// The key below can only read this summary. To revoke it, make a new widget key on the website.
const SERVER = ${JSON.stringify(server)};
const TOKEN = ${JSON.stringify(token)};

const fm = FileManager.local();
const CACHE = fm.joinPath(fm.documentsDirectory(), "budget-widget-cache.json");
// Soft pastel colors to match the website
const BLUE = new Color("#8E7CE0"), RED = new Color("#C45A7F"), GREEN = new Color("#2F9C7C"), ORANGE = new Color("#D9814A");
const TEXT = Color.dynamic(new Color("#2F2A4A"), new Color("#EFEDF8"));
const MUTED = Color.dynamic(new Color("#847F9E"), new Color("#A6A1C0"));
function background() {
  const g = new LinearGradient();
  g.colors = [
    Color.dynamic(new Color("#ECE5FB"), new Color("#1F1B31")),
    Color.dynamic(new Color("#E2F0FB"), new Color("#18202E")),
    Color.dynamic(new Color("#FBE5EF"), new Color("#2A1D2B")),
  ];
  g.locations = [0, 0.5, 1];
  return g;
}

function money(cents) {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}

async function load() {
  try {
    const req = new Request(SERVER + "/api/widget");
    req.headers = { Authorization: "Bearer " + TOKEN };
    req.timeoutInterval = 20;
    const data = await req.loadJSON();
    const code = req.response.statusCode;
    if (code !== 200) throw new Error(code === 401 ? "Widget key no longer works. Make a new one on the website." : (data && data.error) || "Server error " + code);
    fm.writeString(CACHE, JSON.stringify(data));
    return { data, problem: null };
  } catch (e) {
    const problem = String((e && e.message) || e);
    if (fm.fileExists(CACHE)) return { data: JSON.parse(fm.readString(CACHE)), problem };
    return { data: null, problem };
  }
}

function bar(fraction, color, width, height) {
  const ctx = new DrawContext();
  ctx.size = new Size(width, height);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  const track = new Path();
  track.addRoundedRect(new Rect(0, 0, width, height), height / 2, height / 2);
  ctx.addPath(track);
  ctx.setFillColor(new Color("#8E7CE0", 0.18));
  ctx.fillPath();
  const w = Math.max(height, Math.min(1, fraction) * width);
  if (fraction > 0) {
    const fill = new Path();
    fill.addRoundedRect(new Rect(0, 0, w, height), height / 2, height / 2);
    ctx.addPath(fill);
    ctx.setFillColor(color);
    ctx.fillPath();
  }
  return ctx.getImage();
}

function label(stack, text, size, color, weight) {
  const t = stack.addText(text);
  t.font = weight === "bold" ? Font.boldSystemFont(size) : weight === "semibold" ? Font.semiboldSystemFont(size) : Font.systemFont(size);
  t.textColor = color;
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.6;
  return t;
}

async function build() {
  const { data, problem } = await load();
  const w = new ListWidget();
  w.backgroundGradient = background();
  w.setPadding(14, 14, 14, 14);
  w.url = SERVER;
  w.refreshAfterDate = new Date(Date.now() + 30 * 60 * 1000);
  const family = config.widgetFamily || "medium";

  if (!data) {
    label(w, "Budget", 13, MUTED, "semibold");
    w.addSpacer(6);
    const t = label(w, "Can't load yet", 15, TEXT, "semibold");
    w.addSpacer(4);
    const p = w.addText(problem || "");
    p.font = Font.systemFont(11);
    p.textColor = MUTED;
    return w;
  }

  const row = w.addStack();
  const left = row.addStack();
  left.layoutVertically();
  label(left, (data.title || data.monthLabel.split(" ")[0]).toUpperCase(), 11, MUTED, "semibold");
  left.addSpacer(2);
  label(left, money(data.spentCents), 26, TEXT, "bold");
  label(left, "spent", 12, MUTED);
  left.addSpacer(6);

  if (data.budgetCents) {
    const over = data.leftCents < 0;
    left.addImage(bar(data.spentCents / data.budgetCents, over ? RED : BLUE, family === "small" ? 120 : 140, 8));
    left.addSpacer(5);
    label(left, "of " + money(data.budgetCents) + " budget", 11, MUTED);
    if (data.safeToSpendCents !== null && data.safeToSpendCents !== undefined) {
      // "Stay on track": what's still safe to spend on wants, after covering any overspending
      const tight = data.overspentCount > 0;
      label(left, "Safe to spend " + money(data.safeToSpendCents), 13, data.safeToSpendCents > 0 ? (tight ? ORANGE : GREEN) : RED, "semibold");
      label(left, money(data.perDayCents) + "/day" + (data.daysToPayday ? " · payday in " + data.daysToPayday + "d" : "") + (tight ? " · over in " + data.overspentCount : ""), 11, MUTED);
    } else {
      label(left, over ? money(-data.leftCents) + " over" : money(data.leftCents) + " left", 14, over ? RED : GREEN, "semibold");
    }
  } else {
    label(left, "No budget set yet", 12, MUTED);
  }

  if (family !== "small" && data.topCategories && data.topCategories.length) {
    row.addSpacer();
    const right = row.addStack();
    right.layoutVertically();
    label(right, "TOP", 11, MUTED, "semibold");
    right.addSpacer(4);
    for (const c of data.topCategories) {
      const name = c.name || c.category.split("_").map((s) => s[0].toUpperCase() + s.slice(1)).join(" ");
      label(right, name, 12, TEXT);
      const over = c.budgetCents !== null && c.spentCents > c.budgetCents;
      label(right, money(c.spentCents) + (c.budgetCents ? " / " + money(c.budgetCents) : ""), 11, over ? RED : MUTED);
      right.addSpacer(3);
    }
  }

  w.addSpacer();
  const time = new Date(data.generatedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  label(w, (problem ? "⚠︎ Offline · " : "Updated ") + time, 10, problem ? RED : MUTED);
  return w;
}

const widget = await build();
if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  await widget.presentMedium();
}
Script.complete();
`;
}
