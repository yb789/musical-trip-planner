// Nightly check of what Google and Bing know about the site's pages (10 Dec 2026, Yuval's choice of
// the "let the site check Google itself" and "tell Bing about new pages" moves). Runs from
// /api/stats?report=index (Vercel cron, after the ticket-link check, before the daily email):
//
// 1. Sitemap: reads Search Console's record of /sitemap.xml (when Google last read it, errors,
//    warnings). If Google has not read it for SITEMAP_STALE_DAYS days, it resubmits it. Resubmitting
//    needs the service account to have Full permission on the property; with less, the email says so.
// 2. Pages: asks Search Console's URL Inspection API about up to INSPECT_PER_RUN sitemap pages a night
//    (never checked first, then the longest since checked), and keeps the newest answer per page in
//    Neon (gsc_index). The daily email then says how many sitemap pages are on Google and which are
//    not. Google allows 2,000 inspections a day per property; this uses a few dozen.
// 3. IndexNow: tells Bing (and the other IndexNow search engines: Yandex, Seznam, Naver…) about new and
//    changed pages: every sitemap page never sent, or whose <lastmod> is newer than when it was last
//    sent; pages that change every day at most once a week. The key file is static/<INDEXNOW_KEY>.txt.
//    The key is public by design: it only proves the pings come from the site's owner.
//
// Nothing here can change a page or what Google shows; the only writes are the sitemap resubmission
// (the same as pressing "Submit" in Search Console) and the IndexNow pings.
import { neon } from "@neondatabase/serverless";
import { serviceAccountJwt } from "./daily-report.js";
import { sitemapEntries } from "./site-pages.js";

const SITE = "https://musicaltripplanner.com";
const HOST = "musicaltripplanner.com";
export const INDEXNOW_KEY = "677132482bd645758a158e9fe221f663";
const DAY = 86400000;
const INSPECT_PER_RUN = 60;
const CONCURRENCY = 5;
const BUDGET_MS = 45000;          // stats.js has 60 s
const SITEMAP_STALE_DAYS = 7;
const DAILY_RESEND_DAYS = 7;
const ymd = t => new Date(t).toISOString().slice(0, 10);
const errText = e => String((e && e.message) || e).slice(0, 300);

let sqlClient;
function sql() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  if (!sqlClient) sqlClient = neon(process.env.DATABASE_URL);
  return sqlClient;
}
async function ensureTables(db) {
  await db`CREATE TABLE IF NOT EXISTS gsc_index (
    url text PRIMARY KEY, checked_at timestamptz NOT NULL, verdict text, coverage text,
    indexing text, last_crawl text, error text)`;
  await db`CREATE TABLE IF NOT EXISTS gsc_index_runs (run_at timestamptz PRIMARY KEY, summary jsonb NOT NULL)`;
  await db`CREATE TABLE IF NOT EXISTS indexnow_sent (url text PRIMARY KEY, sent_at timestamptz NOT NULL)`;
}

async function getJson(url, init, fetchImpl) {
  const r = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(15000) });
  const text = await r.text();
  if (!r.ok) throw Object.assign(new Error(`${r.status} ${text.slice(0, 200)}`), { status: r.status });
  try { return text ? JSON.parse(text) : {}; } catch { throw new Error(`not JSON: ${text.slice(0, 120)}`); }
}

async function token(sa, scope, now, fetchImpl) {
  const t = await getJson(sa.token_uri || "https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: serviceAccountJwt(sa, now, scope) })
  }, fetchImpl);
  return t.access_token;
}

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}

// Search Console's answer for one page -> the row kept for it.
export function inspectionRow(url, j, at) {
  const r = (j && j.inspectionResult && j.inspectionResult.indexStatusResult) || {};
  return { url, checked_at: at, verdict: r.verdict || "", coverage: r.coverageState || "", indexing: r.indexingState || "", last_crawl: r.lastCrawlTime || "", error: "" };
}
// "Submitted and indexed" / "Indexed, not submitted in sitemap" are on Google; anything else is not.
export const onGoogle = row => !row.error && (row.verdict === "PASS" || /^(Submitted and indexed|Indexed, not submitted in sitemap)$/i.test(row.coverage || ""));

// Which pages to inspect tonight: never checked first (in sitemap order), then pages that were NOT on
// Google at their last check (every night, 14 Dec 2026: the four pages added on 10 Dec still showed
// "unknown to Google, checked 2026-12-11" three days later, because a page waited ~3 nights for its
// turn), then the oldest checked.
export function pickPages(locs, checkedAt, n = INSPECT_PER_RUN, notOnGoogle = new Set()) {
  const never = locs.filter(u => !checkedAt.has(u));
  const off = locs.filter(u => checkedAt.has(u) && notOnGoogle.has(u));
  const seen = locs.filter(u => checkedAt.has(u) && !notOnGoogle.has(u)).sort((a, b) => String(checkedAt.get(a)).localeCompare(String(checkedAt.get(b))));
  return [...never, ...off, ...seen].slice(0, n);
}

// Which pages to send to IndexNow: never sent, or changed since sent (lastmod after the day it was
// sent); a page that changes daily at most every DAILY_RESEND_DAYS days.
export function pickIndexNow(entries, sentAt, now = Date.now()) {
  return entries.filter(e => {
    const url = SITE + e.loc;
    const s = sentAt.get(url);
    if (!s) return true;
    const sentDay = ymd(Date.parse(s));
    if (e.cf === "daily") return now - Date.parse(s) >= DAILY_RESEND_DAYS * DAY - 3600000;
    return !!e.lastmod && e.lastmod > sentDay;
  }).map(e => SITE + e.loc);
}

export async function runIndexCheck({ now = Date.now(), fetchImpl = fetch, store = true, db: dbIn = null } = {}) {
  const started = Date.now(), deadline = started + BUDGET_MS;
  const at = new Date(now).toISOString();
  const entries = sitemapEntries(ymd(now));
  const locs = entries.map(e => SITE + e.loc);
  const summary = { runAt: at, sitemapPages: locs.length, sitemap: null, inspected: 0, errors: [], indexNow: null };
  const db = store ? (dbIn || sql()) : null;
  if (db) await ensureTables(db);

  // ---- Google: sitemap and page inspection ----
  const raw = process.env.GSC_SERVICE_ACCOUNT;
  let sa = null;
  try { sa = raw ? JSON.parse(raw) : null; } catch { summary.errors.push("GSC_SERVICE_ACCOUNT is not valid JSON"); }
  if (!raw) summary.errors.push("GSC_SERVICE_ACCOUNT not configured");
  const site = process.env.GSC_SITE || "sc-domain:musicaltripplanner.com";
  const rows = [];
  if (sa && sa.client_email && sa.private_key) {
    let ro = "";
    try { ro = await token(sa, "https://www.googleapis.com/auth/webmasters.readonly", now, fetchImpl); }
    catch (e) { summary.errors.push(`Search Console sign-in: ${errText(e)}`); }
    if (ro) {
      // Sitemap.
      const base = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site)}/sitemaps`;
      const feed = `${SITE}/sitemap.xml`;
      try {
        const list = await getJson(base, { headers: { Authorization: `Bearer ${ro}` } }, fetchImpl);
        const sm = (list.sitemap || []).find(s => s.path === feed) || null;
        summary.sitemap = sm ? { path: sm.path, lastDownloaded: sm.lastDownloaded || "", lastSubmitted: sm.lastSubmitted || "", isPending: !!sm.isPending,
          errors: Number(sm.errors) || 0, warnings: Number(sm.warnings) || 0, submitted: (sm.contents || []).reduce((n, c) => n + (Number(c.submitted) || 0), 0) } : { path: feed, missing: true };
        const last = Date.parse((sm && sm.lastDownloaded) || "");
        if (!sm || !last || now - last > SITEMAP_STALE_DAYS * DAY) {
          try {
            const rw = await token(sa, "https://www.googleapis.com/auth/webmasters", now, fetchImpl);
            await getJson(`${base}/${encodeURIComponent(feed)}`, { method: "PUT", headers: { Authorization: `Bearer ${rw}` } }, fetchImpl);
            summary.sitemap.resubmitted = true;
          } catch (e) {
            summary.sitemap.resubmitError = e.status === 403 ? "the site's Search Console account needs Full permission to resubmit the sitemap" : errText(e);
          }
        }
      } catch (e) { summary.errors.push(`sitemap: ${errText(e)}`); }
      // Pages.
      let checkedAt = new Map(), notOn = new Set();
      if (db) {
        try {
          const prev = await db`SELECT url, checked_at, verdict, coverage, error FROM gsc_index`;
          checkedAt = new Map(prev.map(r => [r.url, new Date(r.checked_at).toISOString()]));
          notOn = new Set(prev.filter(r => !onGoogle(r)).map(r => r.url));
        }
        catch (e) { summary.errors.push(`reading earlier checks: ${errText(e)}`); }
      }
      const pick = pickPages(locs, checkedAt, INSPECT_PER_RUN, notOn);
      let stop = "";
      await pool(pick, CONCURRENCY, async url => {
        if (stop || Date.now() > deadline) return;
        try {
          const j = await getJson("https://searchconsole.googleapis.com/v1/urlInspection/index:inspect", {
            method: "POST", headers: { Authorization: `Bearer ${ro}`, "Content-Type": "application/json" },
            body: JSON.stringify({ inspectionUrl: url, siteUrl: site, languageCode: "en-GB" })
          }, fetchImpl);
          rows.push(inspectionRow(url, j, at));
        } catch (e) {
          // A refusal for the whole property (no permission, quota spent) stops the run.
          if (e.status === 403 || e.status === 429) stop = e.status === 403 ? "Search Console refused the page check (permission)" : "Search Console's daily page-check limit was reached";
          else rows.push({ url, checked_at: at, verdict: "", coverage: "", indexing: "", last_crawl: "", error: errText(e) });
        }
      });
      if (stop) summary.errors.push(stop);
      summary.inspected = rows.filter(r => !r.error).length;
      if (db) {
        for (const r of rows.filter(r => !r.error)) {
          await db`INSERT INTO gsc_index (url, checked_at, verdict, coverage, indexing, last_crawl, error)
            VALUES (${r.url}, ${r.checked_at}, ${r.verdict}, ${r.coverage}, ${r.indexing}, ${r.last_crawl}, '')
            ON CONFLICT (url) DO UPDATE SET checked_at = EXCLUDED.checked_at, verdict = EXCLUDED.verdict, coverage = EXCLUDED.coverage,
              indexing = EXCLUDED.indexing, last_crawl = EXCLUDED.last_crawl, error = ''`;
        }
      }
    }
  }

  // ---- IndexNow ----
  try {
    let sentAt = new Map();
    if (db) sentAt = new Map((await db`SELECT url, sent_at FROM indexnow_sent`).map(r => [r.url, new Date(r.sent_at).toISOString()]));
    const urlList = pickIndexNow(entries, sentAt, now).slice(0, 10000);
    if (!urlList.length) summary.indexNow = { sent: 0 };
    else {
      const r = await fetchImpl("https://api.indexnow.org/indexnow", {
        method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ host: HOST, key: INDEXNOW_KEY, keyLocation: `${SITE}/${INDEXNOW_KEY}.txt`, urlList }),
        signal: AbortSignal.timeout(15000)
      });
      // 200 = received, 202 = received, key still being checked. Anything else: not sent.
      if (r.status === 200 || r.status === 202) {
        summary.indexNow = { sent: urlList.length, status: r.status };
        if (db) for (const u of urlList) await db`INSERT INTO indexnow_sent (url, sent_at) VALUES (${u}, ${at}) ON CONFLICT (url) DO UPDATE SET sent_at = EXCLUDED.sent_at`;
      } else summary.indexNow = { sent: 0, error: `IndexNow answered ${r.status}` };
    }
  } catch (e) { summary.indexNow = { sent: 0, error: errText(e) }; }

  summary.ms = Date.now() - started;
  if (db) await db`INSERT INTO gsc_index_runs (run_at, summary) VALUES (${at}, ${JSON.stringify(summary)}) ON CONFLICT (run_at) DO NOTHING`;
  return { ...summary, rows };
}

// For the daily email: the newest run (within 36 hours) and the newest answer per sitemap page.
export async function latestIndexCheck({ now = Date.now(), db: dbIn = null } = {}) {
  const db = dbIn || sql();
  await ensureTables(db);
  const runs = await db`SELECT summary FROM gsc_index_runs WHERE run_at > now() - interval '36 hours' ORDER BY run_at DESC LIMIT 1`;
  const locs = new Set(sitemapEntries(ymd(now)).map(e => SITE + e.loc));
  const rows = (await db`SELECT url, to_char(checked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS checked, verdict, coverage, indexing, last_crawl FROM gsc_index`)
    .filter(r => locs.has(r.url));
  return indexSummary(runs[0] ? runs[0].summary : null, rows, locs.size);
}
export function indexSummary(run, rows, total) {
  const on = rows.filter(r => onGoogle(r));
  const off = rows.filter(r => !onGoogle(r)).sort((a, b) => a.url.localeCompare(b.url));
  return { run, total, checked: rows.length, onGoogle: on.length, notOnGoogle: off.map(r => ({ url: r.url, coverage: r.coverage || r.verdict || "unknown", checked: r.checked })) };
}

export function indexCheckLines(ic) {
  if (!ic) return ["The nightly Google index check didn't run (no result in the last 36 hours)."];
  if (ic.error) return [`Google index check: error ${ic.error}`];
  const L = [];
  const run = ic.run;
  if (!run) L.push("The nightly Google index check didn't run in the last 36 hours; the numbers below are from earlier nights.");
  if (ic.checked) L.push(`On Google: ${ic.onGoogle} of the ${ic.checked} sitemap pages checked so far (the sitemap has ${ic.total}; up to ${INSPECT_PER_RUN} are checked a night).`);
  for (const p of ic.notOnGoogle.slice(0, 15)) L.push(`NOT on Google: ${p.url.replace(SITE, "")} (${p.coverage}, checked ${p.checked})`);
  if (ic.notOnGoogle.length > 15) L.push(`…and ${ic.notOnGoogle.length - 15} more (see the attached JSON).`);
  if (run) {
    const sm = run.sitemap;
    if (sm && sm.missing) L.push(`Sitemap: Search Console has no record of ${sm.path}.`);
    else if (sm) L.push(`Sitemap: last read by Google ${sm.lastDownloaded ? sm.lastDownloaded.slice(0, 10) : "never"}${sm.errors ? `, ${sm.errors} error${sm.errors === 1 ? "" : "s"}` : ""}${sm.warnings ? `, ${sm.warnings} warning${sm.warnings === 1 ? "" : "s"}` : ""}.`);
    if (sm && sm.resubmitted) L.push("Sitemap resubmitted to Google tonight (it had not been read for a week).");
    if (sm && sm.resubmitError) L.push(`Sitemap NOT resubmitted: ${sm.resubmitError}.`);
    const n = run.indexNow;
    if (n && n.error) L.push(`IndexNow (Bing): not sent: ${n.error}.`);
    else if (n) L.push(`IndexNow (Bing and others): ${n.sent} new or changed page${n.sent === 1 ? "" : "s"} sent tonight.`);
    for (const e of run.errors || []) L.push(`Problem: ${e}`);
  }
  return L;
}
