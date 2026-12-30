// London Theatre Direct's own lowest price on its button in the finished plan (29 Dec 2026, Yuval:
// "can we … check what is the lowest price in each vendor?"). The site reads it from that seller's
// show page (lib/ltd-prices.js, through /api/tm-link?ltd=). London Theatre Direct is never read for
// real here: the page and the answer are stand-ins (fixtures.js says "couldn't read" by default).
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, planFromStart, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const LOCAL_ONLY = "uses the sample schedule and a stand-in for London Theatre Direct; runs with the local copy";

test("reads one price per performance from the show page, and none when unsure", () => {
  test.skip(!LOCAL, LOCAL_ONLY);
  const r = inSite(`import { ltdPrices, ltdPagePerformances } from "./lib/ltd-prices.js";
    import handler from "./api/tm-link.js";
    let n = 100;
    const perf = (at, from, left) => JSON.stringify({ performanceId: ++n, performanceDate: at, priceFrom: from, label: null, specialOffer: true, offerDescription: null, ticketsAvailability: left, relatedPerformances: [], isMaster: true, ticketsCount: 5 }).replace(/"priceFrom":(\\d+)([,}])/, '"priceFrom":$1.0$2');
    const page = '<script>{"priceCurrency":"GBP","minPrice":19.0,"performances":[' + [
      perf("2027-01-13T14:30:00", 25, 0), perf("2027-01-13T19:30:00", 31.5, 1),
      perf("2027-01-14T19:30:00", 0, 2), perf("2027-01-15T19:30:00", 40, 2), perf("2027-01-16T19:30:00", null, 0)].join(",") + ']}</script>';
    const asked = [];
    const fake = (status, html) => async url => { asked.push(url); return { status, text: async () => html }; };
    const url = "https://www.londontheatredirect.com/musical/wicked-tickets";
    const [a, together] = await Promise.all([ltdPrices(url, { fetchImpl: fake(200, page) }), ltdPrices(url, { fetchImpl: fake(200, page) })]);
    const kept = await ltdPrices(url, { fetchImpl: fake(200, "") });
    const once = asked.length;
    const refused = await ltdPrices("https://www.londontheatredirect.com/play/a-tickets", { fetchImpl: fake(403, page) });
    const down = await ltdPrices("https://www.londontheatredirect.com/play/b-tickets", { fetchImpl: async () => { throw new Error("down"); } });
    const call = async (ltd, ltdOptions) => { let out; await handler({ method: "GET", query: { ltd }, ltdOptions }, { status(s) { out = { status: s }; return this; }, setHeader() {}, end(b) { out.body = JSON.parse(b); } }); return out; };
    const before = asked.length;
    const bad = [];
    for (const u of ["https://example.com/musical/wicked-tickets", "https://www.londontheatredirect.com/booking/performance", "https://www.londontheatredirect.com/musical/not-in-the-guide", url + "?x=1"]) bad.push((await call(u, { fetchImpl: fake(200, page) })).status);
    console.log(JSON.stringify({
      a, same: together === a && kept === a, once, refused, down, dollars: ltdPagePerformances(page.replace("GBP", "USD")),
      api: await call("https://www.londontheatredirect.com/musical/hamilton-west-end-tickets", { fetchImpl: fake(200, page) }), bad, badAsked: asked.length - before - 1
    }));`);
  // Sold out (0, or marked as gone) and unknown prices are left out.
  const prices = { "2027-01-13 14:30": 25, "2027-01-13 19:30": 31.5 };
  const ids = { "2027-01-13 14:30": 101, "2027-01-13 19:30": 102 };
  expect(r.a).toEqual({ ok: true, prices, ids });
  expect([r.same, r.once], "the page is read once and then kept").toEqual([true, 1]);
  expect(r.refused).toEqual({ ok: false, prices: {}, ids: {} });
  expect(r.down).toEqual({ ok: false, prices: {}, ids: {} });
  expect(r.dollars, "only pounds are shown as £").toEqual({ prices: {}, ids: {} });
  expect(r.api).toEqual({ status: 200, body: { ok: true, prices, ids } });
  expect(r.bad, "only show pages in the London guide are read").toEqual([400, 400, 400, 400]);
  expect(r.badAsked).toBe(0);
});

// Finishes a plan with one evening Hamilton (19:30 in the sample schedule) and returns its date.
async function finishHamilton(page, city) {
  await page.goto("/");
  await planFromStart(page, { city });
  await page.locator('button.pc-slot.empty[data-slot="evening"]').first().click();
  await page.locator('#pcList button.pick[data-name="Hamilton"]').filter({ visible: true }).first().click();
  for (const id of ["#duplicateYes", "#tightYes"]) {
    const d = page.locator(id);
    if (await d.isVisible().catch(() => false)) await d.click();
  }
  await expect(page.locator("#pcModalTitle")).toBeHidden();
  await page.locator("#finishBtn").click();
  await page.locator("#finishYes").click();
  await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();
}
// Answers every date of the next 60 days: the matinee at £19, the evening at the price given.
const answer = evening => {
  const prices = {}, ids = {};
  for (let i = 0; i < 60; i++) {
    const d = new Date(Date.now() + i * 86400000).toISOString().slice(0, 10);
    prices[`${d} 14:30`] = 19; ids[`${d} 14:30`] = 500000 + i;
    if (evening) { prices[`${d} 19:30`] = evening; ids[`${d} 19:30`] = 700000 + i; }
  }
  return { ok: true, prices, ids };
};
const SHOW_PAGE = "https://www.londontheatredirect.com/musical/hamilton-west-end-tickets";
// The address that opens the seats of one performance there: /booking/<show>/<MM-YYYY>/<number>.
const seatsPage = (iso, ids) => `https://www.londontheatredirect.com/booking/hamilton-west-end-tickets/${iso.slice(5, 7)}-${iso.slice(0, 4)}/${ids[`${iso} 19:30`]}`;
const targetOf = async a => new URL(await a.getAttribute("href"), "https://musicaltripplanner.com").searchParams;
const isLtd = url => url.pathname === "/api/tm-link" && url.searchParams.has("ltd");

for (const [evening, text] of [[52, "Buy on London Theatre Direct · from £52 ↗"], [52.5, "Buy on London Theatre Direct · from £52.50 ↗"], [0, "Buy on London Theatre Direct ↗"]]) {
  test(`finished plan: ${evening ? `the chosen performance's own price, £${evening}, on London Theatre Direct's button` : "no price when London Theatre Direct has none for that time"}`, async ({ page }) => {
    test.skip(!LOCAL, LOCAL_ONLY);
    const asked = [];
    await page.route(isLtd, route => { asked.push(new URL(route.request().url()).searchParams.get("ltd")); return route.fulfill({ json: answer(evening) }); });
    const answered = page.waitForResponse(r => isLtd(new URL(r.url())));
    await finishHamilton(page, "london");
    await answered;
    const ltd = page.locator("button.book-seller[data-seller=ltd]");
    await expect(ltd).toHaveText(text);
    // The other sellers' buttons never carry it, and there is no general "from" price in the row.
    await expect(page.locator("button.book-seller:not([data-seller=ltd])").filter({ hasText: "£" })).toHaveCount(0);
    await expect(page.locator(".book-price")).toHaveCount(0);
    expect(asked, "asked once per show").toEqual(["https://www.londontheatredirect.com/musical/hamilton-west-end-tickets"]);
    // Nothing sticks out of a small phone, and the button still leads to the seller through /go.
    await page.setViewportSize({ width: 320, height: 700 });
    const box = await ltd.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
    expect(await ltd.evaluate(b => b.scrollWidth - b.clientWidth), "text cut off").toBeLessThanOrEqual(0);
    await ltd.click();
    // 30 Dec 2026 (Yuval pressed "from £52" for 13 Jan and landed on that evening's £122): the link opens the
    // chosen performance; without its number, the show page as before. The affiliate tag stays.
    const iso = await page.locator("li.book-row").first().getAttribute("data-date");
    const go = await targetOf(page.locator("#leaveSellers a.ticket-link[data-seller=ltd]"));
    expect(go.get("u")).toBe(evening ? seatsPage(iso, answer(evening).ids) : SHOW_PAGE);
    expect(go.get("subId1")).toBe("book-hamilton");
    // The saved plan (PDF, Excel) keeps the same address.
    const saved = await page.evaluate(() => selectedRows().map(r => r.ltd));
    expect(new URL(saved[0]).searchParams.get("u")).toBe(go.get("u"));
  });
}

test("New York plans never ask London Theatre Direct for prices", async ({ page }) => {
  test.skip(!LOCAL, LOCAL_ONLY);
  let asked = 0;
  await page.route(isLtd, route => { asked++; return route.fulfill({ json: answer(52) }); });
  await finishHamilton(page, "broadway");
  await expect(page.locator("button.book-seller").first()).toBeVisible();
  await expect(page.locator(".seller-price")).toHaveCount(0);
  expect(asked).toBe(0);
});

test("the planner's Buy tickets box opens the chosen performance too, also when the answer comes while it is open", async ({ page }) => {
  test.skip(!LOCAL, LOCAL_ONLY);
  let release;
  const held = new Promise(ok => { release = ok; });
  await page.route(isLtd, async route => { await held; return route.fulfill({ json: answer(52) }); });
  await page.goto("/");
  await planFromStart(page, { city: "london" });
  await page.locator('button.pc-slot.empty[data-slot="evening"]').first().click();
  await page.locator('#pcList button.pick[data-name="Hamilton"]').filter({ visible: true }).first().click();
  await expect(page.locator("#pcModalTitle")).toBeHidden();
  const iso = await page.evaluate(() => Object.keys(choices()).find(d => choices()[d].evening));
  await page.evaluate(d => window.mhOpenLeave(d, "evening", null), iso);
  const link = page.locator("#leaveSellers a.ticket-link[data-seller=ltd]");
  await expect(link).toBeVisible();
  expect((await targetOf(link)).get("u"), "before the answer: the show page").toBe(SHOW_PAGE);
  release();
  await expect.poll(async () => (await targetOf(link)).get("u")).toBe(seatsPage(iso, answer(52).ids));
  expect((await targetOf(link)).get("subId1")).toBe("planner-hamilton");
});

test("/go sends a London Theatre Direct performance through Impact with its address whole", () => {
  test.skip(!LOCAL, LOCAL_ONLY);
  const u = "https://www.londontheatredirect.com/booking/hamilton-west-end-tickets/01-2027/772760";
  const r = inSite(`import { resolve } from "./lib/go.js"; console.log(JSON.stringify(resolve({ u: ${JSON.stringify(u)}, subId1: "book-hamilton" })));`);
  expect(r.seller).toBe("ltd");
  const target = new URL(r.target);
  expect(target.origin + target.pathname).toBe("https://imp.i108736.net/c/7761524/1029715/11264");
  expect(target.searchParams.get("u")).toBe(u);
  expect(target.searchParams.get("subId1")).toBe("book-hamilton");
});
