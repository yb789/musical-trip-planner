// Grey "Sold out on SeatPlan" buttons (20 Dec 2026, Yuval). SeatPlan's show page lists the next dates
// it has tickets for; Paddington on 20 Dec jumped from 22 Dec to 13 Jan. A date missing from that list
// (and before its last date) gets a grey button that still opens SeatPlan's show page, where the other
// dates are. When the list can't be read, or the date is in it, the button stays a normal one.
// SeatPlan is never read for real here: the list comes from a stand-in (fixtures.js / page.route).
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, planFromStart, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const LOCAL_ONLY = "uses the sample schedule and a stand-in for SeatPlan; runs with the local copy";

test("reads SeatPlan's list of dates with tickets, and says 'sold out' only when sure", () => {
  test.skip(!LOCAL, LOCAL_ONLY);
  const r = inSite(`import { seatPlanAvailability, seatPlanSoldOutOn, seatPlanShowPageOf } from "./lib/seatplan-availability.js";
    import handler from "./api/tm-link.js";
    const page = '<title>Paddington The Musical Tickets</title>' + ["22-dec-2026/2-00pm", "13-jan-2027/7-00pm", "14-jan-2027/2-00pm"]
      .map(p => '<a href="/london/paddington-musical-tickets/tickets/' + p + '/">from</a>').join("");
    const fetched = [];
    const fake = (status, html) => async url => { fetched.push(url); return { status, text: async () => html }; };
    const a = await seatPlanAvailability("https://seatplan.com/london/paddington-musical-tickets/tickets/23-dec-2026/7-00pm/", { fetchImpl: fake(200, page) });
    const again = await seatPlanAvailability("https://seatplan.com/london/paddington-musical-tickets/", { fetchImpl: fake(200, "") });
    const refused = await seatPlanAvailability("https://seatplan.com/new-york/midnight-tickets/", { fetchImpl: fake(202, "") });
    const set = new Set(a.listed);
    let api = null;
    const res = { status() { return this; }, setHeader() {}, end(b) { api = JSON.parse(b); } };
    await handler({ method: "GET", query: { seatplan: "https://seatplan.com/london/wicked-tickets/" }, spOptions: { fetchImpl: fake(200, page) } }, res);
    let bad = null;
    await handler({ method: "GET", query: { seatplan: "https://example.com/x-tickets/" } }, { status() { return this; }, setHeader() {}, end(b) { bad = JSON.parse(b); } });
    console.log(JSON.stringify({
      a, fetchedOnce: fetched.length === 3 && fetched[0] === "https://seatplan.com/london/paddington-musical-tickets/" && again.ok,
      refused: refused.ok,
      d23: seatPlanSoldOutOn(set, "2026-12-23"), d22: seatPlanSoldOutOn(set, "2026-12-22"),
      d13: seatPlanSoldOutOn(set, "2027-01-13"), d20jan: seatPlanSoldOutOn(set, "2027-01-20"), empty: seatPlanSoldOutOn(new Set(), "2026-12-23"),
      www: seatPlanShowPageOf("https://www.seatplan.com/new-york/wicked-broadway-tickets/"), other: seatPlanShowPageOf("https://seatplan.com/london/"),
      api: api && api.ok && api.last, bad: bad && bad.error
    }));`);
  expect(r.a).toEqual({ ok: true, listed: ["2026-12-22", "2027-01-13", "2027-01-14"], last: "2027-01-14" });
  expect(r.fetchedOnce, "the show page is read once and then kept").toBe(true);
  expect(r.refused, "a page SeatPlan refused to show says nothing").toBe(false);
  expect([r.d23, r.d22, r.d13, r.d20jan, r.empty]).toEqual([true, false, false, false, false]);
  expect(r.www).toBe("https://seatplan.com/new-york/wicked-broadway-tickets/");
  expect(r.other).toBe("");
  expect(r.api).toBe("2027-01-14");
  expect(r.bad).toBeTruthy();
});

for (const soldOut of [true, false]) {
  test(`planner: ${soldOut ? "a date SeatPlan has no tickets for gets a grey button to SeatPlan's other dates" : "a date SeatPlan lists keeps the normal button"}`, async ({ page }) => {
    test.skip(!LOCAL, LOCAL_ONLY);
    // New York: no London Theatre Direct, so SeatPlan's button is the first one.
    await page.route(url => url.pathname === "/api/tm-link" && url.searchParams.has("seatplan"), route => {
      const listed = soldOut ? ["2099-01-01"] : Array.from({ length: 60 }, (_, i) => new Date(Date.now() + i * 86400000).toISOString().slice(0, 10)).concat("2099-01-01");
      return route.fulfill({ json: { ok: true, listed, last: "2099-01-01" } });
    });
    await page.goto("/");
    await planFromStart(page, { city: "broadway" });
    await page.locator('button.pc-slot.empty[data-slot="matinee"]').filter({ hasText: /Choose/ }).first().click();
    const pick = page.locator("#pcList button.pick:not([disabled]):not(.selected)").filter({ visible: true }).first();
    await pick.click();
    await expect(page.locator("#pcModalTitle")).toBeHidden();
    await page.locator("#finishBtn").click();
    await page.locator("#finishYes").click();
    await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();

    const sp = page.locator("button.book-seller[data-seller=seatplan]").first();
    if (soldOut) {
      await expect(sp).toHaveClass(/sp-soldout/);
      await expect(sp).toHaveText(/Sold out on SeatPlan · other dates/);
    } else {
      await expect(sp).toHaveText(/Compare on SeatPlan/);
      await expect(sp).not.toHaveClass(/sp-soldout/);
    }
    // Still clickable: the "Buy tickets" box links through /go to SeatPlan.
    await sp.click();
    await expect(page.locator("#leaveTitle")).toBeVisible();
    const link = page.locator("#leaveSellers a.ticket-link[data-seller=seatplan]");
    await expect(link).toHaveText(soldOut ? /^Sold out on SeatPlan · other dates/ : /^Continue to SeatPlan/);
    const go = new URL(await link.getAttribute("href"), page.url());
    expect(go.pathname).toBe("/go");
    const u = go.searchParams.get("u");
    if (soldOut) expect(u).toMatch(/^https:\/\/seatplan\.com\/new-york\/[a-z0-9-]+-tickets\/$/);
    else expect(u).not.toMatch(/^https:\/\/seatplan\.com\/new-york\/[a-z0-9-]+-tickets\/$/);
  });
}
