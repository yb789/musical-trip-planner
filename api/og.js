import fs from "node:fs";
import { createRequire } from "node:module";
import satori from "satori";
import { Resvg, initWasm } from "@resvg/resvg-wasm";
import { loadPlan, isValidCode, planStats, showsWord, cityShort, rangeLabel } from "../lib/plans.js";

// Generates the site's share image and app icons on demand (no binary files in the repo).
//   /api/og                  -> 1200x630 Open Graph / Twitter card image (PNG)
//   /api/og?icon=180         -> square PNG icon (favicon / apple-touch-icon / manifest)
//   /api/og?icon=512&maskable=1 -> full-bleed icon for Android adaptive icons / Google Play
//   /api/og?plan=abc123      -> share image for one saved itinerary (used by /plan/<code>)
//   /api/og?week=london&kind=musicals|plays&start=YYYY-MM-DD -> the week's timetable as a picture (lib/week-page.js)
//   /pin/london/wicked       -> 1000x1500 picture for "Save to Pinterest" (show pages and guides)
// Runs on the Node runtime: satori (HTML-like element tree -> SVG) + resvg (SVG -> PNG).
// Fonts are fetched once from Google Fonts and cached in memory for the life of the instance.
// @vercel/og itself only works inside Next.js on the edge runtime, hence the direct libraries.

const require = createRequire(import.meta.url);
let wasmReady;
function ensureWasm() {
  if (!wasmReady) wasmReady = initWasm(fs.readFileSync(require.resolve("@resvg/resvg-wasm/index_bg.wasm")));
  return wasmReady;
}

const FONT_UA = "Mozilla/5.0 (Windows NT 6.1; WOW64; rv:20.0) Gecko/20100101 Firefox/20.0"; // old UA -> Google serves TTF
const fontCache = new Map();
// Google Fonts now and then doesn't answer (a connection timeout gave a 500 instead of a picture,
// 23 Dec 2026), so each request gets three tries. An error page is never kept as a font.
async function fetchOk(url, options) {
  for (let left = 2; ; left--) {
    try {
      const r = await fetch(url, options);
      if (!r.ok) throw new Error(`Google Fonts answered ${r.status}`);
      return r;
    } catch (err) {
      if (!left) throw err;
      await new Promise(done => setTimeout(done, 300));
    }
  }
}
async function googleFont(family, weight) {
  const key = `${family}:${weight}`;
  if (fontCache.has(key)) return fontCache.get(key);
  const p = (async () => {
    const css = await fetchOk(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@${weight}&display=swap`, { headers: { "User-Agent": FONT_UA } }).then(r => r.text());
    const url = css.match(/src:\s*url\(([^)]+)\)/)?.[1];
    if (!url) throw new Error(`No font URL for ${family} ${weight}`);
    return Buffer.from(await fetchOk(url).then(r => r.arrayBuffer()));
  })();
  fontCache.set(key, p);
  p.catch(() => fontCache.delete(key));
  return p;
}
async function fonts() {
  const [serifBold, sans, sansBold] = await Promise.all([googleFont("Playfair Display", 700), googleFont("Inter", 400), googleFont("Inter", 700)]);
  return [
    { name: "serif", data: serifBold, weight: 700, style: "normal" },
    { name: "sans-serif", data: sans, weight: 400, style: "normal" },
    { name: "sans-serif", data: sansBold, weight: 700, style: "normal" }
  ];
}

export async function renderPng(element, width, height) {
  await ensureWasm();
  const svg = await satori(element, { width, height, fonts: await fonts() });
  return Buffer.from(new Resvg(svg, { fitTo: { mode: "width", value: width } }).render().asPng());
}

const INK = "#17130f";
const GOLD = "#d6a860";
const PAPER = "#fffdf8";
const CURTAIN = ["#7a1c18", "#8c2220"];

const h = (type, style, ...children) => ({ type, props: { style, children: children.length === 0 ? undefined : children.length === 1 ? children[0] : children } });

function curtain(width, height, stripes) {
  const w = width / stripes;
  return h("div", { display: "flex", width, height },
    ...Array.from({ length: stripes }, (_, i) => h("div", { width: w, height, backgroundColor: CURTAIN[i % 2] }))
  );
}

export function shareImage() {
  return h("div", {
      width: 1200, height: 630, display: "flex", position: "relative",
      background: "linear-gradient(135deg, #17130f 0%, #35251c 100%)", color: PAPER, fontFamily: "serif"
    },
    h("div", { position: "absolute", left: 0, top: 0, display: "flex" }, curtain(150, 630, 7)),
    h("div", { position: "absolute", right: 0, top: 0, display: "flex" }, curtain(150, 630, 7)),
    h("div", { position: "absolute", left: 190, right: 190, top: 64, height: 4, backgroundColor: GOLD }),
    h("div", { position: "absolute", left: 190, right: 190, bottom: 64, height: 4, backgroundColor: GOLD }),
    h("div", { position: "absolute", left: 150, right: 150, top: 0, bottom: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" },
      h("div", { fontSize: 74, fontWeight: 700, color: PAPER, marginBottom: 18, whiteSpace: "nowrap" }, "Musical Trip Planner"),
      h("div", { fontSize: 34, color: "#eadfd5", fontFamily: "sans-serif", whiteSpace: "nowrap" }, "Plan West End & Broadway shows by date"),
      h("div", { fontSize: 34, color: "#eadfd5", fontFamily: "sans-serif", marginBottom: 34, whiteSpace: "nowrap" }, "One matinee + one evening, every day of your trip"),
      h("div", { display: "flex", border: `3px solid ${GOLD}`, borderRadius: 29, padding: "12px 34px", fontSize: 26, fontWeight: 700, color: GOLD, fontFamily: "sans-serif" }, "Free  ·  Live schedules  ·  No ads"),
      h("div", { fontSize: 26, fontWeight: 700, color: GOLD, marginTop: 40, fontFamily: "sans-serif" }, "musicaltripplanner.com")
    )
  );
}

// Share image for one saved itinerary (/api/og?plan=CODE): headline + first few show names.
export function planImage(plan) {
  const { shows, names } = planStats(plan);
  const shown = names.slice(0, 4).map(n => (n.length > 34 ? n.slice(0, 33) + "…" : n));
  const more = names.length - shown.length;
  const rows = shown.map(n => h("div", { display: "flex", alignItems: "center", fontSize: 30, fontFamily: "sans-serif", color: PAPER, marginBottom: 10, whiteSpace: "nowrap" },
    h("div", { width: 10, height: 10, borderRadius: 5, backgroundColor: GOLD, marginRight: 18 }), n));
  if (more > 0) rows.push(h("div", { fontSize: 26, fontFamily: "sans-serif", color: "#cdbfb2", marginTop: 4 }, `+ ${more} more`));
  return h("div", {
      width: 1200, height: 630, display: "flex", position: "relative",
      background: "linear-gradient(135deg, #17130f 0%, #35251c 100%)", color: PAPER, fontFamily: "serif"
    },
    h("div", { position: "absolute", left: 0, top: 0, display: "flex" }, curtain(110, 630, 5)),
    h("div", { position: "absolute", right: 0, top: 0, display: "flex" }, curtain(110, 630, 5)),
    h("div", { position: "absolute", left: 150, right: 150, top: 56, height: 4, backgroundColor: GOLD }),
    h("div", { position: "absolute", left: 150, right: 150, bottom: 56, height: 4, backgroundColor: GOLD }),
    h("div", { position: "absolute", left: 150, right: 150, top: 0, bottom: 0, display: "flex", flexDirection: "column", justifyContent: "center", paddingLeft: 40, paddingRight: 40 },
      h("div", { fontSize: 24, fontWeight: 700, color: GOLD, fontFamily: "sans-serif", letterSpacing: 2, marginBottom: 14 }, "MY MUSICAL TRIP"),
      h("div", { fontSize: 60, fontWeight: 700, color: PAPER, marginBottom: 6, whiteSpace: "nowrap" }, `${showsWord(plan)} in ${cityShort(plan.city)}`),
      h("div", { fontSize: 34, color: "#eadfd5", fontFamily: "sans-serif", marginBottom: 30, whiteSpace: "nowrap" }, rangeLabel(plan.ranges)),
      h("div", { display: "flex", flexDirection: "column" }, ...rows),
      h("div", { fontSize: 24, fontWeight: 700, color: GOLD, marginTop: 34, fontFamily: "sans-serif" }, "Planned with musicaltripplanner.com")
    )
  );
}

// Picture for "Save to Pinterest" (21 Dec 2026): 2:3, few large words under a stage curtain.
export function pinImage(card) {
  const n = card.title.length, longest = Math.max(...card.title.split(/\s+/).map(w => w.length));
  const size = Math.min(n <= 14 ? 150 : n <= 24 ? 124 : n <= 40 ? 100 : 78, Math.floor(1300 / longest));
  const line = (style, text) => h("div", { display: "flex", justifyContent: "center", textAlign: "center", width: 880, fontFamily: "sans-serif", ...style }, text);
  return h("div", {
      width: 1000, height: 1500, display: "flex", flexDirection: "column", alignItems: "center",
      background: "linear-gradient(180deg, #17130f 0%, #4a1613 100%)", color: PAPER, fontFamily: "serif"
    },
    h("div", { display: "flex" }, curtain(1000, 190, 14)),
    h("div", { width: 1000, height: 10, backgroundColor: GOLD }),
    line({ fontSize: 34, fontWeight: 700, color: GOLD, letterSpacing: 6, marginTop: 60 }, "MUSICAL TRIP PLANNER"),
    h("div", { display: "flex", flex: 1, flexDirection: "column", alignItems: "center", justifyContent: "center", width: 880 },
      line({ fontFamily: "serif", fontSize: size, fontWeight: 700, lineHeight: 1.1 }, card.title),
      line({ fontSize: 38, color: "#eadfd5", marginTop: 36 }, card.place),
      h("div", { width: 160, height: 6, backgroundColor: GOLD, marginTop: 50, marginBottom: 44 }),
      ...card.facts.map(f => line({ fontSize: 42, fontWeight: 700, marginBottom: 18 }, f))
    ),
    h("div", { display: "flex", alignItems: "center", justifyContent: "center", width: 1000, height: 150, backgroundColor: GOLD, color: INK, fontSize: 42, fontWeight: 700, fontFamily: "sans-serif" }, "Free  ·  musicaltripplanner.com")
  );
}

// The week's timetable as one tall picture (1 Jan 2027), to post or send. Carries both addresses Yuval
// asked for: the page of this week's times, and the planner for your own dates.
export function weekImage(p) {
  const W = 1080, NAME = 300, COL = Math.floor((W - 30 - NAME) / p.days.length);
  // London in wine and cream, New York in the blue of its side of the opening screen.
  const { DARK, MAIN, CREAM, EVENING, ROW, ROW2, LINE, DAYBAR } = p.blue
    ? { DARK: "#0e1f5b", MAIN: "#14226b", CREAM: "#f2f7ff", EVENING: "#2746b0", ROW: "#ffffff", ROW2: "#eaf3ff", LINE: "#cbdaf0", DAYBAR: "#d3e3fb" }
    : { DARK: "#2a1216", MAIN: "#7a1326", CREAM: "#fff7e6", EVENING: "#3b2350", ROW: "#fffdf6", ROW2: "#fbf4e6", LINE: "#e6d6b6", DAYBAR: "#f1e2c4" };
  const sans = { fontFamily: "sans-serif", fontWeight: 700 };
  const time = (text, matinee) => h("div", { display: "flex", justifyContent: "center", width: Math.min(98, COL - 6), height: 38, alignItems: "center", borderRadius: 8, fontSize: 28, ...sans, backgroundColor: matinee ? "#ffc93c" : EVENING, color: matinee ? DARK : "#ffffff" }, text);
  const rows = p.rows.map((r, i) => {
    const lines = Math.min(3, Math.ceil(r.title.length / 15)), most = Math.max(...r.days.map(d => d.length));
    const height = Math.max(lines * 36 + 16, most * 41 + 11, 76);
    return { height, el: h("div", { display: "flex", alignItems: "center", width: W, height, paddingLeft: 15, backgroundColor: i % 2 ? ROW2 : ROW, borderBottom: `2px solid ${LINE}` },
      h("div", { display: "flex", width: NAME, paddingLeft: 10, paddingRight: 8, fontSize: 30, lineHeight: 1.15, color: DARK, ...sans }, r.title),
      ...r.days.map(d => h("div", { display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", width: COL, gap: 3 }, ...d.map(t => time(t.text, t.matinee))))) };
  });
  const HEAD = 290, DAYS = 138, FOOT = 350, height = HEAD + DAYS + FOOT + rows.reduce((n, r) => n + r.height, 0);
  const text = (style, t) => h("div", { display: "flex", ...style }, t);
  return { width: W, height, element: h("div", { display: "flex", flexDirection: "column", width: W, height, backgroundColor: ROW2, color: DARK },
    h("div", { display: "flex", flexDirection: "column", justifyContent: "center", width: W, height: HEAD, paddingLeft: 32, backgroundColor: MAIN, color: CREAM, borderBottom: "10px solid #e9b23c" },
      text({ fontFamily: "serif", fontWeight: 700, fontSize: p.title.length > 22 ? 66 : 78, lineHeight: 1.1 }, p.title),
      text({ fontFamily: "sans-serif", fontSize: 34, marginTop: 10 }, p.sub),
      h("div", { display: "flex", alignItems: "center", fontSize: 29, fontFamily: "sans-serif", marginTop: 20, gap: 12 }, time(p.example[0], true), text({ marginRight: 22 }, "matinee"), h("div", { display: "flex", border: `2px solid ${CREAM}`, borderRadius: 10 }, time(p.example[1], false)), text({}, "evening"))),
    h("div", { display: "flex", alignItems: "center", width: W, height: DAYS, paddingLeft: 15 + NAME, backgroundColor: DAYBAR },
      ...p.days.map(d => h("div", { display: "flex", flexDirection: "column", alignItems: "center", width: COL }, text({ fontFamily: "serif", fontWeight: 700, fontSize: 36, lineHeight: 1.1 }, d.name), text({ fontFamily: "sans-serif", fontSize: 25 }, d.date), text({ ...sans, fontSize: 24, color: MAIN }, `${d.on} on`)))),
    ...rows.map(r => r.el),
    h("div", { display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", width: W, height: FOOT, backgroundColor: MAIN, color: CREAM, fontFamily: "sans-serif" },
      text({ fontSize: 30 }, "Get tickets for any of these times:"),
      text({ ...sans, fontSize: 42, color: "#ffd365", marginBottom: 20 }, p.page),
      text({ fontSize: 30 }, "Going on other dates? Plan them free:"),
      text({ ...sans, fontSize: 42, color: "#ffd365", marginBottom: 18 }, p.home),
      text({ fontSize: 23 }, `${p.checked ? `Times listed on ${p.checked}. ` : ""}Sold-out shows may be missing. Check before you book.`), text({ fontSize: 23 }, p.star))) };
}

// maskable = full-bleed square (no rounded corners) with the "M" inside the central safe zone,
// for Android adaptive icons (manifest purpose "maskable") and the Google Play store icon.
export function iconImage(size, maskable = false) {
  const band = Math.round(size * (maskable ? 0.24 : 0.2));
  return h("div", { width: size, height: size, display: "flex", flexDirection: "column", backgroundColor: INK, borderRadius: maskable ? 0 : Math.round(size * 0.22), overflow: "hidden" },
    curtain(size, band, 8),
    h("div", { flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: GOLD, fontFamily: "serif", fontWeight: 700, fontSize: Math.round(size * (maskable ? 0.46 : 0.62)), lineHeight: 1, paddingBottom: maskable ? Math.round(size * 0.06) : 0 }, "M")
  );
}

export default async function handler(req, res) {
  try {
    const icon = Number((req.query && req.query.icon) || 0);
    const pin = String((req.query && req.query.pin) || "");
    const planCode = String((req.query && req.query.plan) || "").toLowerCase();
    let element = shareImage(), w = 1200, hgt = 630;
    if (icon >= 16 && icon <= 1024) { element = iconImage(icon, String((req.query && req.query.maskable) || "") === "1"); w = hgt = icon; }
    else if (pin) {
      // Loaded only here, so the icons and share images never depend on the show data.
      const { pinCard } = await import("../lib/site-pages.js");
      const card = pinCard(pin, String(req.query.slug || "").toLowerCase());
      if (!card) { res.setHeader("Cache-Control", "public, max-age=60, s-maxage=600"); return res.status(404).json({ error: "no picture for this page" }); }
      element = pinImage(card); w = 1000; hgt = 1500;
    }
    else if (req.query && req.query.week) {
      // Only the weeks the page offers, and only from the stored schedule: this address can't start a live read.
      const city = String(req.query.week), kind = String(req.query.kind || "musicals"), start = String(req.query.start || "");
      const { CITIES, matineeWeekOptions } = await import("../lib/site-pages.js");
      const { weekPicture, ticketmasterExtras } = await import("../lib/week-page.js");
      const { storedSchedule } = await import("../lib/schedule-cache.js");
      const now = new Date(), known = Object.hasOwn(CITIES, city) && ["musicals", "plays"].includes(kind) && [now.toISOString().slice(0, 10), ...matineeWeekOptions(now)].includes(start);
      const data = known ? await storedSchedule(city, new Date(start + "T12:00:00Z"), { maxAgeMs: 7 * 24 * 3600 * 1000 }) : null;
      const extras = data ? await ticketmasterExtras(city, [data.start, data.end], { budgetMs: 4000 }) : null;
      const picture = data && weekPicture(city, kind, data, { now, extras: extras.performances });
      if (!picture) { res.setHeader("Cache-Control", "public, max-age=60, s-maxage=600"); return res.status(404).json({ error: "no picture for this week" }); }
      const image = weekImage(picture), png = await renderPng(image.element, image.width, image.height);
      res.setHeader("Content-Type", "image/png");
      res.setHeader("Content-Disposition", `inline; filename="${city}-${kind}-${start}.png"`);
      res.setHeader("Cache-Control", extras.complete ? "public, max-age=300, s-maxage=3600, stale-while-revalidate=10800" : "public, max-age=60, s-maxage=600");
      return res.status(200).send(png);
    }
    else if (planCode) {
      try {
        const found = isValidCode(planCode) ? await loadPlan(planCode) : null;
        if (found) element = planImage(found.plan); // unknown code / DB trouble -> generic share image
      } catch (e) { console.error("plan lookup failed, using generic image", e); }
    }
    const png = await renderPng(element, w, hgt);
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=604800, stale-while-revalidate=2592000");
    res.status(200).send(png);
  } catch (err) {
    console.error("og image failed", err);
    res.status(500).json({ error: String(err && err.message || err) });
  }
}
