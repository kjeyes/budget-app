/**
 * The Scriptable widget script, with your website address and widget key filled in.
 * The widget only asks the server for a summary (spent, budget, left) — it never handles transactions.
 */
export function widgetScript(server: string, token: string): string {
  return `// Budget widget for Scriptable — made by your budget website.
// It shows what's left from this paycheck and the app's top heads-up. Refreshes about every 30 minutes.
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

  // What's left from this paycheck (worked out by the app — no budget needed)
  const leftCents = typeof data.leftCents === "number" ? data.leftCents : 0;
  const behind = leftCents < 0;
  label(left, money(Math.abs(leftCents)), 26, behind ? RED : TEXT, "bold");
  label(left, behind ? "past what came in" : "left", 12, MUTED);
  left.addSpacer(6);
  if (data.inCents > 0) {
    left.addImage(bar(data.spentCents / data.inCents, behind ? RED : BLUE, family === "small" ? 120 : 140, 8));
    left.addSpacer(5);
  }
  const bits = [];
  if (!behind && data.perDayCents) bits.push("≈ " + money(data.perDayCents) + "/day");
  if (data.daysToPayday) bits.push("payday in " + data.daysToPayday + "d");
  if (bits.length) label(left, bits.join(" · "), 11, MUTED);

  // Medium widget: the app's top heads-up (or your top categories)
  if (family !== "small") {
    row.addSpacer(12);
    const right = row.addStack();
    right.layoutVertically();
    if (data.nudge) {
      label(right, data.nudge.tone === "good" ? "NICE" : "HEADS UP", 11, data.nudge.tone === "alert" ? RED : data.nudge.tone === "good" ? GREEN : MUTED, "semibold");
      right.addSpacer(4);
      const t = right.addText(data.nudge.text);
      t.font = Font.systemFont(12);
      t.textColor = TEXT;
      t.lineLimit = 5;
      t.minimumScaleFactor = 0.8;
    } else if (data.topCategories && data.topCategories.length) {
      label(right, "TOP", 11, MUTED, "semibold");
      right.addSpacer(4);
      for (const c of data.topCategories) {
        label(right, c.name || c.category, 12, TEXT);
        label(right, money(c.spentCents), 11, MUTED);
        right.addSpacer(3);
      }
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
