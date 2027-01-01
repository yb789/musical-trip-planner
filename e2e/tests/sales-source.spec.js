// Where each sale came from (Yuval, 21 Dec 2026: "do we have a record for each link that we got
// commision where it came from?"). A ticket click tells Impact the page of ours it was on (subId3) and
// what brought the visitor that day (subId2); sales without those tags are matched to our own click
// counter; the daily email and the dashboard list every sale with its source (lib/sales.js).
// Made-up sales and clicks only; Impact and the database are never called.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL, IMPACT, apiGet, reachSeller } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";
const SEATPLAN = "https://www.seatplan.com/london/wicked-tickets/";
const GO = `/go?u=${encodeURIComponent(SEATPLAN)}&subId1=e2e-test&nt=1`;

test("a real click tells the seller which page of ours it came from", async ({ page }) => {
  await page.goto("/about/");
  await page.evaluate(href => {
    const a = document.createElement("a");
    a.href = href; a.textContent = "E2E ticket link"; a.id = "e2e-link"; a.target = "_blank"; a.rel = "noopener nofollow sponsored";
    a.style.cssText = "position:fixed;top:0;left:0;z-index:99999;background:#fff;padding:12px";
    document.body.appendChild(a);
  }, GO);
  const popup = page.waitForEvent("popup");
  await page.click("#e2e-link");
  const { url } = await reachSeller(await popup);
  expect(url).toMatch(IMPACT.seatplan);
  const q = new URL(url).searchParams;
  expect(q.get("u")).toBe(SEATPLAN);
  expect(q.get("subId1")).toBe("e2e-test");
  expect(q.get("subId3")).toBe("about");
});

test("the Continue page keeps the page the visitor came from", async ({ request, baseURL }) => {
  const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
  const get = async referer => (await apiGet(request, GO, { maxRedirects: 0, headers: { "user-agent": ua, referer } })).text();
  expect(await get(new URL("/london/hamilton/", baseURL).href)).toContain("&amp;pg=london_hamilton\"");
  // Another site's address is never passed on, nor a shared plan's private code.
  expect(await get("https://example.com/london/hamilton/")).not.toContain("pg=");
  const plan = await get(new URL("/plan/AbC123xyz", baseURL).href);
  expect(plan).toContain("&amp;pg=plan\"");
  expect(plan.toLowerCase()).not.toContain("abc123xyz");
});

test("/go adds the visitor's source, and never waits long or fails for it", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const r = inSite(`import { handleGo } from "./lib/go.js";
    const run = async (sourceOf, { query = {}, headers = {}, method = "GET" } = {}) => {
      const out = { headers: {} }; const t = Date.now();
      const res = { setHeader(k, v) { out.headers[k] = v; }, status() { return res; }, end(b) { out.body = b || ""; } };
      await handleGo({ method, url: "/go?x=1", headers: { host: "musicaltripplanner.com", "user-agent": "Mozilla/5.0 Chrome/141.0", referer: "https://musicaltripplanner.com/london/hamilton/", ...headers },
        query: { u: "https://www.londontheatredirect.com/musical/hamilton-tickets", subId1: "top-hamilton", ck: Date.now().toString(36), ...query } }, res, { store: async () => true, sourceOf });
      return { ms: Date.now() - t, status: res.statusCode, to: out.headers.Location || "", body: out.body };
    };
    console.error = () => {};
    let asked = 0;
    const out = {
      post: await run(async () => "utm-reddit-1214-thewestend"), direct: await run(async () => ""), odd: await run(async () => "bad value <x>"),
      broken: await run(async () => { throw new Error("no database"); }), slow: await run(() => new Promise(ok => setTimeout(() => ok("google.com"), 1500))),
      optedOut: await run(async () => { asked++; return "google.com"; }, { query: { nt: "1" } }),
      bot: await run(async () => { asked++; return "google.com"; }, { query: { ck: "" } }),
      button: await run(async () => "google.com", { method: "POST", query: { ck: "", pg: "london_hamilton" }, headers: { referer: "https://musicaltripplanner.com/go?u=x" } }),
      official: await run(async () => "google.com", { query: { u: "https://www.broadway.com/shows/wicked/" } })
    };
    console.log(JSON.stringify({ ...out, asked })); process.exit(0);`);
  const tags = to => { const q = new URL(to).searchParams; return [q.get("subId1"), q.get("subId2"), q.get("subId3")]; };
  expect(tags(r.post.to)).toEqual(["top-hamilton", "utm-reddit-1214-thewestend", "london_hamilton"]);
  expect(tags(r.direct.to)).toEqual(["top-hamilton", "direct", "london_hamilton"]);
  for (const k of ["odd", "broken", "slow", "optedOut"]) {
    expect(r[k].status, k).toBe(303);
    expect(tags(r[k].to), k).toEqual(["top-hamilton", null, "london_hamilton"]);
  }
  expect(r.slow.ms).toBeLessThan(900);
  expect(r.asked, "the source is not looked up for an opted-out browser or a bot").toBe(0);
  expect(r.bot.status).toBe(200);
  expect(r.bot.body).not.toContain("i108736");
  expect(r.button.body).toContain("subId2=google.com&amp;subId3=london_hamilton");
  expect(r.official.to).toBe("https://www.broadway.com/shows/wicked/");
});

test("every sale is kept with its source: from its tags, or matched to our own clicks", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const r = inSite(`import { salesReport } from "./lib/sales.js"; import { emailBodies } from "./lib/daily-report.js";
    process.env.IMPACT_ACCOUNT_SID = "test"; process.env.IMPACT_AUTH_TOKEN = "test";
    const a = (Id, EventDate, SubId1, extra = {}) => ({ Id, EventDate, SubId1, CampaignName: "SeatPlan", State: "PENDING", Payout: "1.5", Amount: "50", Currency: "ILS", ...extra });
    const actions = [
      a("1", "2026-12-20T10:00:00Z", "top-wicked", { SubId2: "utm-pin-9", SubId3: "london_wicked" }),
      a("2", "2026-12-18T12:30:00Z", "holiday-six", { ReferringDate: "2026-12-18T12:00:00Z" }),
      a("3", "2026-12-17T12:00:00Z", "show-cats"),
      a("4", "2026-12-16T12:00:00Z", "show-evita"),
      a("5", "2026-12-15T12:00:00Z", "planner-annie", { State: "REVERSED" })];
    const clicks = [
      { at: "2026-12-18T09:00:00Z", show: "holiday-six", ref: "google.com", page: "/" },
      { at: "2026-12-18T12:00:20Z", show: "holiday-six", ref: "utm-reddit-1218-thewestend", page: "/london/boxing-day/" },
      { at: "2026-12-16T09:00:00Z", show: "show-cats", ref: "", page: "" }, { at: "2026-12-17T13:00:00Z", show: "show-cats", ref: "bing.com", page: "/x/" }];
    // Already in the record: number 5 with its source, and an old sale Impact no longer lists.
    const saved = {}; let asked = null;
    const old = id => ({ id, saleAt: "2026-06-01T00:00:00.000Z", clickAt: null, seller: "Ticketmaster", state: "PENDING", payout: 2, amount: 9, currency: "ILS", subId: "show-old", source: "google.com", page: "/london/old/", how: "click" });
    const store = { read: async () => [old("0"), { ...old("5"), subId: "planner-annie" }], save: async s => { saved[s.id] = s; }, clicks: async ids => { asked = ids; return clicks; } };
    const urls = [];
    const fetchImpl = async url => { urls.push(url); return { ok: true, json: async () => ({ Actions: urls.length === 1 ? [] : actions }) }; };
    const now = Date.parse("2026-12-21T04:00:00Z");
    const sales = await salesReport({ now, fetchImpl, store });
    const failed = await salesReport({ now, fetchImpl: async () => ({ ok: false, status: 500 }), store });
    const { text } = emailBodies({ date: "2026-12-21", sales, linkCheck: { error: "x" } });
    const noSales = emailBodies({ date: "2026-12-21", linkCheck: { error: "x" } }).text;
    console.log(JSON.stringify({ sales, failed, saved: Object.keys(saved), asked, urls, text, noSales }));`);
  const got = Object.fromEntries(r.sales.rows.map(s => [s.id, [s.source, s.page, s.how]]));
  expect(got).toEqual({
    1: ["utm-pin-9", "/london/wicked/", "tag"],
    2: ["utm-reddit-1218-thewestend", "/london/boxing-day/", "click"], // the click at the time Impact gives, not the earlier one
    3: ["direct", "", "likely"],                                       // the last click before the sale
    4: ["", "", ""],                                                   // no click found: said so, not guessed
    5: ["google.com", "/london/old/", "click"],                        // kept from the record
    0: ["google.com", "/london/old/", "click"]                         // older than Impact's window: still there
  });
  expect(r.sales.rows.find(s => s.id === "5").state).toBe("REVERSED");
  expect(r.asked.sort()).toEqual(["holiday-six", "show-cats", "show-evita"]);
  expect(r.saved.sort()).toEqual(["1", "2", "3", "4", "5"]);
  // Impact answers at most 45 days a call.
  for (const u of r.urls) {
    const q = new URL(u).searchParams;
    expect(Date.parse(q.get("ActionDateEnd")) - Date.parse(q.get("ActionDateStart"))).toBeLessThanOrEqual(45 * 86400000);
  }
  // Impact down: the record is still shown, with the error.
  expect(r.failed.rows.length).toBe(2);
  expect(r.failed.error).toContain("500");
  expect(r.text).toContain("Latest ticket sales and where they came from");
  expect(r.text).toContain("Wicked (SeatPlan). Came from Our link: pin-9; button: ticket box on the show page, on /london/wicked/.");
  expect(r.text).toContain("Evita (SeatPlan). Where the buyer came from is not known; button: times table on the show page.");
  expect(r.noSales).not.toContain("Latest ticket sales");
});

test("the dashboard's data script lists the sales, and leaves the list alone when there is none", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-sales-"));
  const run = (name, report) => {
    fs.writeFileSync(path.join(dir, name + ".json"), JSON.stringify({ kind: "mtp-daily", date: "2026-12-21", ...report }));
    execFileSync("python3", ["-I", path.join(ROOT, "scripts", "dashboard_data.py"), path.join(dir, name + ".json"), path.join(dir, name)], { stdio: ["ignore", "pipe", "pipe"] });
    const file = path.join(dir, name, "sales.json");
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
  };
  const sale = { id: "1", saleAt: "2026-12-18T12:30:00.000Z", seller: "SeatPlan", state: "PENDING", payout: 1.5, amount: 50, currency: "ILS", subId: "holiday-mamma-mia", source: "direct", page: "/london/boxing-day/", how: "tag" };
  const rows = run("some", { sales: { rows: [sale, { ...sale, id: "2", saleAt: "2026-12-19T00:00:00.000Z", source: "", page: "", how: "" }] } });
  expect(rows.map(r => r.id)).toEqual(["2", "1"]);
  expect(rows[0]).toMatchObject({ came_from: "not known", sure: "not known" });
  expect(rows[1]).toEqual({ id: "1", date: "2026-12-18", show: "Mamma mia", seller: "SeatPlan", came_from: "Direct / app (no source)", sure: "certain",
    button: "Christmas and New Year pages", page: "/london/boxing-day/", commission: 1.5, amount: 50, currency: "ILS", state: "Pending" });
  // What the buyer paid for the tickets (1 Jan 2027): the dashboard adds it up per seller. A sale without one counts as 0.
  expect(rows[0].amount).toBe(50);
  expect(run("no-amount", { sales: { rows: [{ ...sale, amount: undefined }] } })[0].amount).toBe(0);
  expect(run("failed", { sales: { error: "no database" } })).toBeNull();
  expect(run("older", {})).toBeNull();
});
