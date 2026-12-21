// The sales record: every sale the sellers report through Impact, with where the buyer came from
// (Yuval, 21 Dec 2026: "do we have a record for each link that we got commission where it came from?").
//
// Until then a sale carried only subId1: which button and which show ("top-hadestown"). Two additions:
//   1. /go (lib/go.js) now also sends subId2 = the visitor's source that day (google.com,
//      utm-reddit-1214-thewestend, "direct") and subId3 = the page of ours the button was on. Impact
//      gives them back with the sale, so those sales are known for certain (how = "tag").
//   2. A sale without them (all sales before this change, or a click whose source could not be read in
//      time) is matched to our own click counter: the /go click with the same subId1 closest to the
//      time Impact says the buyer clicked (how = "click"), or, when Impact gives no usable click time,
//      the last such click before the sale (how = "likely").
// Kept for good in the Neon table impact_sales (one row per sale, by Impact's own id), because the
// daily report only looks 30 days back. The daily email lists the newest sales and carries all of them
// in its JSON; scripts/dashboard_data.py turns those into sales.json for the dashboard.
import { sql, ensureTable } from "./events.js";

const DAY = 86400000;
const TAG_RE = /^[a-z0-9][a-z0-9._-]{0,79}$/;
const text = v => String(v == null ? "" : v);
const num = v => Number(v) || 0;
const iso = v => { const t = Date.parse(text(v)); return Number.isFinite(t) ? new Date(t).toISOString() : null; };

// ---------- the two tags on a ticket click ----------
// "" is a visitor without a source (typed in, a bookmark, an app that hides it).
export function sourceTag(ref) {
  const s = text(ref).toLowerCase();
  return s === "" ? "direct" : TAG_RE.test(s) ? s : "";
}
// "/london/hamilton/" -> "london_hamilton", "/" -> "home". A shared plan's code is private: only "plan".
export function pageTag(pathname) {
  const p = text(pathname).toLowerCase().replace(/^\/+|\/+$/g, "");
  if (!p || p === "index.html") return "home";
  if (/^plan(\/|$)/.test(p)) return "plan";
  const tag = p.replace(/\//g, "_");
  return TAG_RE.test(tag) ? tag : "";
}
export function pageOfTag(tag) {
  const t = text(tag).toLowerCase();
  if (!TAG_RE.test(t)) return "";
  if (t === "home") return "/";
  return t === "plan" ? "/plan/" : `/${t.replace(/_/g, "/")}/`;
}
const cleanPage = p => pageOfTag(pageTag(p));
// The page a request to /go came from: its Referer, when that is a page of this same site.
export function pageTagOfReferer(headers) {
  try {
    const u = new URL(text(headers?.referer));
    if (u.host !== text(headers?.host) || u.pathname === "/go") return "";
    return pageTag(u.pathname);
  } catch { return ""; }
}

// ---------- Impact ----------
// Impact's action -> our row. No name, address or order number of the buyer is read.
export function saleOf(a) {
  const tagged = TAG_RE.test(text(a.SubId2).toLowerCase());
  return {
    id: text(a.Id), saleAt: iso(a.EventDate), clickAt: iso(a.ReferringDate),
    seller: text(a.CampaignName), state: text(a.State), payout: num(a.Payout), amount: num(a.Amount), currency: text(a.Currency),
    subId: text(a.SubId1).toLowerCase(),
    source: tagged ? text(a.SubId2).toLowerCase() : "", page: pageOfTag(a.SubId3), how: tagged ? "tag" : ""
  };
}

// The last 90 days in two calls (Impact answers at most 45 days at a time), so a sale that is reversed
// or approved weeks later gets its new state.
export async function impactSales({ now = Date.now(), fetchImpl = fetch } = {}) {
  const sid = process.env.IMPACT_ACCOUNT_SID, token = process.env.IMPACT_AUTH_TOKEN;
  if (!sid || !token) throw new Error("IMPACT_ACCOUNT_SID / IMPACT_AUTH_TOKEN not configured");
  const headers = { Accept: "application/json", Authorization: "Basic " + Buffer.from(`${sid}:${token}`).toString("base64") };
  const stamp = t => new Date(t).toISOString().slice(0, 19) + "Z";
  const sales = new Map();
  for (const [from, to] of [[now - 88 * DAY, now - 44 * DAY], [now - 44 * DAY, now]]) {
    let url = `https://api.impact.com/Mediapartners/${encodeURIComponent(sid)}/Actions?ActionDateStart=${stamp(from)}&ActionDateEnd=${stamp(to)}`;
    for (let page = 0; url && page < 10; page++) {
      const r = await fetchImpl(url, { headers });
      if (!r.ok) throw new Error(`Impact ${r.status}`);
      const j = await r.json();
      for (const a of Array.isArray(j.Actions) ? j.Actions : []) { const s = saleOf(a); if (s.id && s.saleAt) sales.set(s.id, s); }
      url = j["@nextpageuri"] ? `https://api.impact.com${j["@nextpageuri"]}` : "";
    }
  }
  return [...sales.values()];
}

// ---------- matching a sale without tags to our own clicks ----------
const CLICK_WINDOW_MS = 10 * 60 * 1000;
// clicks: [{ at, show, ref, page }]. Returns { source, page, how } or null.
export function matchClick(sale, clicks) {
  const same = clicks.filter(c => c.show === sale.subId).map(c => ({ ...c, t: Date.parse(c.at) })).filter(c => Number.isFinite(c.t));
  const found = (c, how) => ({ source: sourceTag(c.ref), page: c.page ? cleanPage(c.page) : "", how });
  const clickAt = sale.clickAt ? Date.parse(sale.clickAt) : NaN;
  if (Number.isFinite(clickAt)) {
    const near = same.filter(c => Math.abs(c.t - clickAt) <= CLICK_WINDOW_MS).sort((a, b) => Math.abs(a.t - clickAt) - Math.abs(b.t - clickAt))[0];
    if (near) return found(near, "click");
  }
  const saleAt = Date.parse(sale.saleAt);
  const last = same.filter(c => c.t <= saleAt && saleAt - c.t <= 30 * DAY).sort((a, b) => b.t - a.t)[0];
  return last ? found(last, "likely") : null;
}

// People's /go clicks for these subIds, each with the first source that visitor's page views carried that
// day and the page of the browser's own note of the same tap. A visitor without a page view that day is
// not a person (lib/events.js, 14 Dec 2026). `q` is the sql tag, so a test can run it too.
export function clicksForSalesSql(q, subIds, since) {
  return q`SELECT g.created_at AS at, g.show, coalesce(s.ref, '') AS ref, coalesce(t.page, '') AS page
    FROM events g
    LEFT JOIN LATERAL (SELECT ref FROM events p WHERE p.event = 'pageview' AND p.ref <> '' AND p.day_hash = g.day_hash
      ORDER BY p.created_at LIMIT 1) s ON true
    LEFT JOIN LATERAL (SELECT page FROM events c WHERE c.event = 'ticket_click' AND c.day_hash = g.day_hash
      AND c.created_at BETWEEN g.created_at - interval '1 minute' AND g.created_at + interval '1 minute'
      ORDER BY abs(extract(epoch FROM c.created_at - g.created_at)) LIMIT 1) t ON true
    WHERE g.event = 'go_click' AND g.show = ANY(${subIds}) AND g.created_at > ${since}
      AND EXISTS (SELECT 1 FROM events v WHERE v.event = 'pageview' AND v.day_hash = g.day_hash)`;
}

// The first source this visitor's page views carried today, for /go ("" = none).
export async function visitorSource(hash) {
  await ensureTable();
  const r = await sql()`SELECT ref FROM events WHERE event = 'pageview' AND ref <> '' AND day_hash = ${hash}
    AND created_at > now() - interval '1 day' ORDER BY created_at LIMIT 1`;
  return r[0]?.ref || "";
}

// ---------- the table ----------
const neonStore = {
  async read() {
    await sql()`CREATE TABLE IF NOT EXISTS impact_sales (
      id text PRIMARY KEY, sale_at timestamptz NOT NULL, click_at timestamptz, seller text NOT NULL DEFAULT '',
      state text NOT NULL DEFAULT '', payout numeric NOT NULL DEFAULT 0, amount numeric NOT NULL DEFAULT 0, currency text NOT NULL DEFAULT '',
      sub_id text NOT NULL DEFAULT '', source text NOT NULL DEFAULT '', page text NOT NULL DEFAULT '', how text NOT NULL DEFAULT '',
      updated_at timestamptz NOT NULL DEFAULT now())`;
    const rows = await sql()`SELECT * FROM impact_sales`;
    return rows.map(r => ({ id: r.id, saleAt: iso(r.sale_at), clickAt: r.click_at ? iso(r.click_at) : null, seller: r.seller, state: r.state,
      payout: num(r.payout), amount: num(r.amount), currency: r.currency, subId: r.sub_id, source: r.source, page: r.page, how: r.how }));
  },
  async save(s) {
    await sql()`INSERT INTO impact_sales (id, sale_at, click_at, seller, state, payout, amount, currency, sub_id, source, page, how)
      VALUES (${s.id}, ${s.saleAt}, ${s.clickAt}, ${s.seller}, ${s.state}, ${s.payout}, ${s.amount}, ${s.currency}, ${s.subId}, ${s.source}, ${s.page}, ${s.how})
      ON CONFLICT (id) DO UPDATE SET click_at = EXCLUDED.click_at, state = EXCLUDED.state, payout = EXCLUDED.payout, amount = EXCLUDED.amount,
        currency = EXCLUDED.currency, source = EXCLUDED.source, page = EXCLUDED.page, how = EXCLUDED.how, updated_at = now()`;
  },
  async clicks(subIds, since) { await ensureTable(); return clicksForSalesSql(sql(), subIds, since); }
};

// Brings the record up to date and returns every sale ever recorded, newest first. If Impact can't be
// read, the record is returned as it stands, with the error.
export async function salesReport({ now = Date.now(), fetchImpl = fetch, store = neonStore } = {}) {
  const known = new Map((await store.read()).map(s => [s.id, s]));
  let error = "";
  try {
    const fresh = await impactSales({ now, fetchImpl });
    // A source once found is kept: our own clicks are only searched for sales that have none.
    for (const s of fresh) { const k = known.get(s.id); if (!s.how && k?.how) Object.assign(s, { source: k.source, page: k.page, how: k.how }); }
    const open = fresh.filter(s => !s.how && s.subId);
    if (open.length) {
      const first = Math.min(...open.map(s => Math.min(Date.parse(s.saleAt), Date.parse(s.clickAt || s.saleAt))));
      const clicks = await store.clicks([...new Set(open.map(s => s.subId))], new Date(first - 30 * DAY).toISOString());
      for (const s of open) Object.assign(s, matchClick(s, clicks) || {});
    }
    for (const s of fresh) { await store.save(s); known.set(s.id, s); }
  } catch (e) { error = text(e?.message || e).slice(0, 300); }
  const rows = [...known.values()].sort((a, b) => text(b.saleAt).localeCompare(text(a.saleAt)));
  return error ? { rows, error } : { rows };
}
