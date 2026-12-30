// London Theatre Direct (Impact affiliate, approved 9 Dec 2026, London only). Yuval, 9 Dec 2026: it
// comes first among London sellers because it pays the highest commission. The guide keeps one page
// there per London show (the "ltd" field of data/shows-london.json); every button goes through /go.
// /go itself is covered in go.spec.js, the show-page box in show-ticket-box.spec.js, the Christmas pages
// in holiday-days.spec.js and christmas-week.spec.js, and the planner's Buy tickets box in planner.spec.js.
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";
const LTD_PAGE = /^https:\/\/www\.londontheatredirect\.com\/(musical|play|pantomime)\/[a-z0-9-]+$/;

test("every London Theatre Direct link in the guide is one of its show pages, and only in London", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const london = JSON.parse(fs.readFileSync(path.join(ROOT, "data/shows-london.json"), "utf8")).shows;
  const ny = JSON.parse(fs.readFileSync(path.join(ROOT, "data/shows-broadway.json"), "utf8")).shows;
  const withLtd = london.filter(s => s.ltd);
  expect(withLtd.length).toBeGreaterThan(30);
  for (const s of withLtd) expect(s.ltd, s.id).toMatch(LTD_PAGE);
  // One page per show: two shows never share a London Theatre Direct page.
  expect(new Set(withLtd.map(s => s.ltd)).size).toBe(withLtd.length);
  expect(ny.filter(s => s.ltd)).toEqual([]);
});

test("London Theatre Direct links are tracked through Impact, first on London show pages, never on Broadway", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const r = inSite(`import { renderShow, ltdPage, sellerOf, affiliateUrl, goPath } from "./lib/site-pages.js";
    import { resolve, continuePage } from "./lib/go.js";
    process.env.TICKETMASTER_API_KEY = "test";
    const now = Date.parse("2026-12-09T10:00:00Z");
    const ev = (name, date, time) => ({ name, url: "https://www.ticketmaster.co.uk/x/event/" + date + time.replace(":", ""),
      dates: { start: { localDate: date, localTime: time + ":00", dateTime: date + "T" + time + ":00Z" }, status: { code: "onsale" } },
      priceRanges: [], _embedded: { venues: [{ name: "Theatre", city: { name: "London" } }] } });
    const fetchFor = name => async () => ({ ok: true, status: 200, json: async () => ({ _embedded: { events: [ev(name, "2026-12-12", "14:30"), ev(name, "2026-12-12", "19:30")] } }) });
    const page = "https://www.londontheatredirect.com/musical/hamilton-west-end-tickets";
    console.log(JSON.stringify({
      hamilton: await renderShow("london", "hamilton", { fetchImpl: fetchFor("Hamilton"), now, seatPlanPage: null }),
      broadway: await renderShow("new-york", "hamilton", { fetchImpl: fetchFor("Hamilton"), now, seatPlanPage: null }),
      without: await renderShow("london", "million-dollar-quartet", { fetchImpl: fetchFor("Million Dollar Quartet"), now, seatPlanPage: null }),
      rules: {
        ok: ltdPage("london", { ltd: page }), ny: ltdPage("new-york", { ltd: page }), closed: ltdPage("london", { ltd: page, closed: true }),
        other: ltdPage("london", { ltd: "https://example.com/musical/x" }), query: ltdPage("london", { ltd: page + "?x=1" })
      },
      seller: sellerOf(page), evil: sellerOf("https://www.londontheatredirect.com.evil.example/musical/x"),
      impact: affiliateUrl(page, "show-hamilton"), go: goPath(page, "show-hamilton"),
      resolved: resolve({ u: page, subId1: "show-hamilton" }), cont: continuePage("ltd", "/go")
    }));`);
  // Only real London Theatre Direct show pages of London shows that are still on.
  expect(r.rules).toEqual({ ok: "https://www.londontheatredirect.com/musical/hamilton-west-end-tickets", ny: "", closed: "", other: "", query: "" });
  // /go accepts its pages, sends them through the Impact link with the page and where the click came from.
  expect(r.seller).toBe("ltd");
  expect(r.evil).toBeNull();
  expect(r.impact).toBe("https://imp.i108736.net/c/7761524/1029715/11264?u=https%3A%2F%2Fwww.londontheatredirect.com%2Fmusical%2Fhamilton-west-end-tickets&subId1=show-hamilton");
  expect(r.go).toBe("/go?u=https%3A%2F%2Fwww.londontheatredirect.com%2Fmusical%2Fhamilton-west-end-tickets&subId1=show-hamilton");
  expect(r.resolved).toEqual({ seller: "ltd", subId: "show-hamilton", target: r.impact });
  expect(r.cont).toContain("<title>Continue to London Theatre Direct</title>");
  // London show page: the box, the times table and the buttons under "no times" all start with it.
  const box = (r.hamilton.match(/<section class="card nexttix"[\s\S]*?<\/section>/) || [""])[0];
  expect(box).toMatch(/<span class="btns"><a class="btn tix ltd" href="\/go\?u=https%3A%2F%2Fwww\.londontheatredirect\.com%2Fmusical%2Fhamilton-west-end-tickets&amp;subId1=top-hamilton"[^>]*>/);
  expect((box.match(/class="btn tix ltd"/g) || []).length).toBe(2);
  expect(box).toMatch(/rel="noopener nofollow sponsored"/);
  const dates = (r.hamilton.match(/<div class="card" id="dates">[\s\S]*?<\/table>/) || [""])[0];
  expect((dates.match(/<span class="sellers"><a class="chip ltd"/g) || []).length).toBe(2);
  expect(r.hamilton).toContain('choose <span translate="no">London Theatre Direct</span>, SeatPlan or Ticketmaster.');
  // The privacy and terms pages already say some links are affiliate links; the seller is named there too.
  // New York and a closed London show (14 Dec 2026: was Come Alive, which LTD does sell): no London
  // Theatre Direct anywhere on the page.
  expect(r.broadway).not.toContain("londontheatredirect");
  expect(r.broadway).not.toContain("London Theatre Direct");
  expect(r.without).not.toContain("londontheatredirect");
});

test("the privacy and terms pages name London Theatre Direct among the affiliate sellers", async ({ page }) => {
  for (const href of ["/privacy/", "/terms/"]) {
    const res = await page.goto(href);
    expect(res.status(), href).toBe(200);
    await expect(page.locator("main")).toContainText("London Theatre Direct, SeatPlan and Ticketmaster");
  }
});

// 9 Dec 2026, live run after #155: on a 390px iPhone, /london/wicked/ was 457px wide because the
// "London Theatre Direct" button under each time in the dates table could not wrap.
test("a London show page with three sellers under every time still fits an iPhone screen", async ({ page }) => {
  test.skip(!LOCAL, CODE_ONLY);
  const { html } = inSite(`import { renderShow } from "./lib/site-pages.js";
    process.env.TICKETMASTER_API_KEY = "test";
    const now = Date.parse("2026-12-09T10:00:00Z");
    const ev = (date, time) => ({ name: "Wicked", url: "https://www.ticketmaster.co.uk/w/event/" + date + time.replace(":", ""),
      dates: { start: { localDate: date, localTime: time + ":00", dateTime: date + "T" + time + ":00Z" }, status: { code: "onsale" } },
      priceRanges: [{ min: 35, currency: "GBP" }], _embedded: { venues: [{ name: "Apollo Victoria Theatre", city: { name: "London" } }] } });
    const events = ["2026-12-10", "2026-12-11", "2026-12-12"].flatMap(d => [ev(d, "14:30"), ev(d, "19:30")]);
    const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ _embedded: { events } }) });
    console.log(JSON.stringify({ html: await renderShow("london", "wicked", { fetchImpl, now, seatPlanPage: "https://seatplan.com/london/wicked-tickets/" }) }));`);
  expect(html).toContain('class="chip ltd"');
  for (const width of [390, 375]) {
    await page.setViewportSize({ width, height: 800 });
    await page.setContent(html);
    const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    expect(scroll, `wider than a ${width}px screen`).toBeLessThanOrEqual(inner);
  }
});

// 17 Dec 2026, Yuval asked whether Hamilton in London is sold only by SeatPlan. In the planner it was not,
// but the saved plan (Excel and PDF) listed only SeatPlan and Ticketmaster, and Ticketmaster doesn't sell
// Hamilton. The saved plan now carries London Theatre Direct first for London shows it sells, as a full
// /go address tagged export-<show>; New York plans have none.
for (const city of ["london", "broadway"]) {
  test(`the saved plan's rows carry London Theatre Direct ${city === "london" ? "for London shows it sells" : "never in New York"}`, async ({ page }) => {
    test.skip(!LOCAL, "uses the sample schedule, which has Hamilton every evening");
    const { planFromStart } = await import("./fixtures.js");
    await page.goto("/");
    await planFromStart(page, { city });
    await page.locator('button.pc-slot.empty[data-slot="evening"]').first().click();
    await page.locator('#pcList button.pick[data-name="Hamilton"]').filter({ visible: true }).first().click();
    for (const id of ["#duplicateYes", "#tightYes"]) {
      const d = page.locator(id);
      if (await d.isVisible().catch(() => false)) await d.click();
    }
    await expect(page.locator("#pcModalTitle")).toBeHidden();
    const rows = await page.evaluate(() => selectedRows().map(r => ({ musical: r.musical, ltd: r.ltd || "" })));
    expect(rows.length).toBeGreaterThan(0);
    const ham = rows.find(r => /^Hamilton/.test(r.musical));
    if (city === "london") {
      expect(ham.ltd).toBe("https://musicaltripplanner.com/go?u=" + encodeURIComponent("https://www.londontheatredirect.com/musical/hamilton-west-end-tickets") + "&subId1=export-hamilton");
    } else {
      for (const r of rows) expect(r.ltd, r.musical).toBe("");
    }
  });
}

test("the Excel file and the PDF have a London Theatre Direct column, first, only when a row has its link", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const pdf = fs.readFileSync(path.join(ROOT, "pdf-export.js"), "utf8");
  const patch = fs.readFileSync(path.join(ROOT, "patch-booking-checklist.mjs"), "utf8");
  expect(html).not.toContain("Tickets on London Theatre Direct"); // the source is patched at build time
  expect(patch).toContain("'Tickets on London Theatre Direct','Tickets on SeatPlan','Tickets on Ticketmaster'");
  expect(patch).toContain("if(!rows.some(r=>r.ltd))");
  const defs = pdf.slice(pdf.indexOf("const linkDefs"), pdf.indexOf("].filter(d => rows.some(r => isUrl(r[d.key])))"));
  expect(defs.indexOf("key: 'ltd'")).toBeGreaterThan(-1);
  expect(defs.indexOf("key: 'ltd'")).toBeLessThan(defs.indexOf("key: 'ticket'"));
});

// 30 Dec 2026: Yuval pressed the button for 13 Jan and landed on that evening's performance. The show page
// there starts on today, so the "Buy tickets" box says which date and time to choose. Only for that seller.
for (const city of ["london", "broadway"]) {
  test(`the Buy tickets box ${city === "london" ? "says which date to choose on London Theatre Direct" : "has no London Theatre Direct line in New York"}`, async ({ page }) => {
    test.skip(!LOCAL, "uses the sample schedule, which has Hamilton every evening");
    const { planFromStart } = await import("./fixtures.js");
    await page.goto("/");
    await planFromStart(page, { city });
    await page.locator('button.pc-slot.empty[data-slot="evening"]').first().click();
    await page.locator('#pcList button.pick[data-name="Hamilton"]').filter({ visible: true }).first().click();
    await expect(page.locator("#pcModalTitle")).toBeHidden();
    const iso = await page.evaluate(() => Object.keys(choices()).find(d => choices()[d].evening));
    const open = seller => page.evaluate(([d, s]) => window.mhOpenLeave(d, "evening", s), [iso, seller]);
    const line = page.locator("#leavePick");
    await open(null);
    await expect(page.locator("#leaveTitle")).toBeVisible();
    if (city === "london") {
      const day = await page.evaluate(d => fmt(d, { weekday: "short", day: "numeric", month: "short" }), iso);
      await expect(line).toHaveText(`London Theatre Direct opens on today's date. Choose ${day}, 19:30 in its calendar.`);
      await open("seatplan");
    }
    await expect(line).toBeHidden();
  });
}

// London Theatre Direct's partner terms forbid reading its pages by program (30 Dec 2026): the live price on
// its button (29 Dec) was removed for good. The planner asks for nothing from it and shows no price of it.
test("no price is read from London Theatre Direct, and its button shows none", async ({ page }) => {
  test.skip(!LOCAL, "uses the sample schedule, which has Hamilton every evening");
  const { planFromStart } = await import("./fixtures.js");
  const asked = [];
  page.on("request", r => { if (/[?&]ltd=/.test(r.url())) asked.push(r.url()); });
  await page.goto("/");
  await planFromStart(page, { city: "london" });
  await page.locator('button.pc-slot.empty[data-slot="evening"]').first().click();
  await page.locator('#pcList button.pick[data-name="Hamilton"]').filter({ visible: true }).first().click();
  await expect(page.locator("#pcModalTitle")).toBeHidden();
  await page.locator("#finishBtn").click();
  await page.locator("#finishYes").click();
  await expect(page.locator("button.book-seller[data-seller=ltd]")).toHaveText("Buy on London Theatre Direct ↗");
  expect(asked).toEqual([]);
  let status = 0;
  const { default: handler } = await import("../../api/tm-link.js");
  await handler({ method: "GET", query: { ltd: "https://www.londontheatredirect.com/musical/hamilton-west-end-tickets" } }, { status(s) { status = s; return this; }, setHeader() {}, end() {} });
  expect(status, "the site's own price address is gone").toBe(400);
});
