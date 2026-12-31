// "Save to Pinterest" (21 Dec 2026): show pages and guides have a button that opens Pinterest's own
// save window with the page's address and a tall picture drawn for that page (/pin/<section>/<slug>).
// iPhones and iPads don't get it: Pinterest's app opens there and offers no way to save (30 Dec 2026).
// The tests read the button's address and the picture; they never open Pinterest.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";

const NOT_ON_IOS = "iPhones and iPads don't get the button";
const isIos = info => info.project.name.includes("safari");

function check(href, page, picture) {
  const u = new URL(href);
  expect(u.origin + u.pathname).toBe("https://www.pinterest.com/pin/create/button/");
  expect(u.searchParams.get("url")).toBe(`https://musicaltripplanner.com${page}?utm_source=pinterest-save`);
  expect(u.searchParams.get("media")).toBe(`https://musicaltripplanner.com${picture}`);
  expect(u.searchParams.get("description").length).toBeGreaterThan(20);
}

test("a guide's Save to Pinterest button carries that guide's address and picture", async ({ page }, info) => {
  test.skip(isIos(info), NOT_ON_IOS);
  await page.goto("/guides/theatre-trip-gift/");
  const button = page.getByRole("link", { name: "Save to Pinterest" });
  await expect(button).toBeVisible();
  check(await button.getAttribute("href"), "/guides/theatre-trip-gift/", "/pin/guides/theatre-trip-gift");
});

test("the button is at the top, seen without scrolling, and does not widen the page", async ({ page }, info) => {
  test.skip(isIos(info), NOT_ON_IOS);
  for (const url of ["/london/wicked/", "/new-york/wicked/", "/guides/theatre-trip-gift/"]) {
    await page.goto(url);
    const button = page.getByRole("link", { name: "Save to Pinterest" });
    await expect(button, url).toHaveCount(1);
    await expect(button, url).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), url).toBeLessThanOrEqual(0);
  }
});

test("no button on an iPhone or an iPad, and the title still fits", async ({ page }) => {
  // What each device says about itself; an iPad calls itself a Macintosh, but has a touch screen.
  const devices = [
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1", 5],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15", 5]
  ];
  await page.addInitScript(list => {
    const [ua, touch] = list[Number(new URLSearchParams(location.search).get("device") || 0)];
    Object.defineProperty(navigator, "userAgent", { get: () => ua });
    Object.defineProperty(navigator, "maxTouchPoints", { get: () => touch });
  }, devices);
  for (const url of ["/london/wicked/?device=0", "/london/wicked/?device=1", "/guides/theatre-trip-gift/?device=0"]) {
    await page.goto(url);
    await expect(page.locator("header h1"), url).toBeVisible();
    await expect(page.locator("#pinSave"), url).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), url).toBeLessThanOrEqual(0);
  }
});

test("show pages have the button, closed shows do not", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const r = inSite(`import { renderShow, guide, pinCard } from "./lib/site-pages.js";
    const opts = { fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({}) }), seatPlanPage: null };
    const href = html => ((html.match(/id="pinSave" href="([^"]+)"/) || [])[1] || "").replace(/&amp;/g, "&");
    const closed = guide("london").find(g => g.closed);
    const all = ["london", "new-york"].flatMap(c => guide(c).map(g => pinCard(c, g.id))).filter(Boolean);
    console.log(JSON.stringify({ open: href(await renderShow("london", "wicked", opts)), ny: href(await renderShow("new-york", "hamilton", opts)),
      closed: closed ? href(await renderShow("london", closed.id, opts)) : "", unknown: [pinCard("london", "nope"), pinCard("paris", "wicked"), pinCard("guides", "nope"), pinCard("constructor", "x")],
      count: all.length, texts: all.map(x => x.text + x.facts.join(" ")).join(" ") }));`);
  check(r.open, "/london/wicked/", "/pin/london/wicked");
  check(r.ny, "/new-york/hamilton/", "/pin/new-york/hamilton");
  expect(r.closed).toBe("");
  expect(r.unknown).toEqual([null, null, null, null]);
  expect(r.count).toBeGreaterThan(50);
  expect(r.texts).not.toMatch(/undefined|null|commission/i);
});

test("the picture is a tall PNG for a real page and 404 for anything else", async ({ request }) => {
  for (const url of ["/pin/london/wicked", "/pin/guides/theatre-trip-gift"]) {
    const res = await request.get(url);
    expect(res.status(), url).toBe(200);
    expect(res.headers()["content-type"]).toContain("image/png");
    const png = await res.body();
    expect([png.readUInt32BE(16), png.readUInt32BE(20)], "width and height").toEqual([1000, 1500]);
  }
  expect((await request.get("/pin/london/not-a-show")).status()).toBe(404);
});

test("the picture is still drawn when Google Fonts fails the first time", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const r = inSite(`const real = globalThis.fetch, seen = new Set(); let failed = 0;
    globalThis.fetch = async (url, options) => { // each address: first a dropped connection or an error page, then the real answer
      if (!seen.has(String(url))) { seen.add(String(url)); if (failed++ % 2) return new Response("busy", { status: 503 }); throw new TypeError("fetch failed"); }
      return real(url, options); };
    const { default: og } = await import("./api/og.js");
    const out = { status: 0, bytes: 0 };
    const res = { setHeader() {}, status(s) { out.status = s; return res; }, send(b) { out.bytes = b.length; }, json(x) { out.error = x.error; } };
    await og({ query: { pin: "london", slug: "wicked" } }, res);
    console.log(JSON.stringify({ ...out, failed }));`);
  expect(r.failed).toBeGreaterThan(1);
  expect(r).toMatchObject({ status: 200 });
  expect(r.bytes).toBeGreaterThan(10_000);
});
