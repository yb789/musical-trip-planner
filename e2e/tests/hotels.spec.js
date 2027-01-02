// Hotels near the theatres (1 Jan 2027, Yuval's choice "Box and show pages"): "Stay near your shows" under the
// ticket list in "Your plan is ready", and one small "Hotels near this theatre" link under the tickets on show
// pages. Both open Booking.com through Stay22, by way of /go. The tests never open Stay22 or Booking.com.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test, expect, apiGet, planFromStart, reachSeller, LOCAL, STUB_TEXT } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";
const AID = "musicaltripplanner";
const SCHEDULE_WAIT = LOCAL ? 15_000 : 150_000;
const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const LYCEUM = "https://www.stay22.com/allez/booking?address=Lyceum%20Theatre%2C%20London&checkin=2027-03-11&checkout=2027-03-14";

test("/go takes only our own hotel search, and builds the address with our partner name itself", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const r = inSite(`import { resolve, continuePage } from "./lib/go.js";
    import { hotelPage } from "./lib/hotels.js";
    import { normalizeEvent } from "./lib/events.js";
    const t = u => resolve({ u, subId1: "hotelshow-the-lion-king" })?.target ?? null;
    const ok = ${JSON.stringify(LYCEUM)};
    console.log(JSON.stringify({ ok: resolve({ u: ok, subId1: "hotelshow-the-lion-king" }),
      stolen: t(ok + "&aid=someone-else&campaign=x&link=https%3A%2F%2Fevil.example"), noDates: t("https://www.stay22.com/allez/booking?address=Minskoff%20Theatre%2C%20New%20York"),
      renamed: t("https://www.stay22.com/allez/booking?address=Tom%20Stoppard%20Theatre%2C%20London"),
      unknown: [hotelPage("london", "Some New Theatre"), hotelPage("new-york", "New York"), hotelPage("new-york", "constructor")],
      backwards: t(ok.replace("2027-03-14", "2027-03-01")),
      bad: ["https://www.stay22.com/", "https://www.stay22.com/allez/expedia?address=Lyceum%20Theatre%2C%20London", "https://www.stay22.com/allez/booking", "https://www.stay22.com/allez/booking?address=Hotel%2C%20Paris", "https://www.stay22.com/allez/booking?address=Some%20New%20Theatre%2C%20London",
        "https://www.stay22.com.evil.example/allez/booking?address=Lyceum%20Theatre%2C%20London", "http://www.stay22.com/allez/booking?address=Lyceum%20Theatre%2C%20London", "https://www.booking.com/"].map(t),
      page: continuePage("stay22", "/go"), beacon: normalizeEvent({ event: "hotel_click", page: "/" }) }));`);
  const target = "https://www.stay22.com/allez/booking?aid=musicaltripplanner&address=Lyceum%20Theatre%2C%20London&checkin=2027-03-11&checkout=2027-03-14&adults=2&campaign=hotelshow_the_lion_king";
  expect(r.ok).toEqual({ seller: "stay22", subId: "hotelshow-the-lion-king", target });
  expect(r.stolen).toBe(target);
  expect(r.noDates).toBe("https://www.stay22.com/allez/booking?aid=musicaltripplanner&address=Minskoff%20Theatre%2C%20New%20York&adults=2&campaign=hotelshow_the_lion_king");
  expect(r.backwards).not.toContain("checkin");
  expect(r.bad).toEqual(r.bad.map(() => null));
  // 1 Jan 2027: Booking.com doesn't know the Tom Stoppard Theatre's new name and showed hotels in Oxford, so a
  // theatre it can't find goes by its place on the map, and one nobody has tried yet gets no link.
  expect(r.renamed).toContain("address=Tom%20Stoppard%20Theatre%2C%20London&lat=51.51&lng=-0.1275&");
  expect(r.unknown).toEqual(["", "", ""]);
  // The page a visitor without the click stamp sees speaks of hotels, not tickets.
  expect(r.page).toContain("Hotels are booked on Booking.com's own site.");
  expect(r.page).toContain("check that it shows the right place and dates");
  expect(r.page).not.toContain("Tickets are sold");
  // Counted by the server only.
  expect(r.beacon).toBeNull();
});

test("hotel clicks are counted apart from ticket clicks, and programs are not counted", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const r = inSite(`import { handleGo } from "./lib/go.js";
    import { summaryLines } from "./lib/daily-report.js";
    const run = async (u, person) => { const stored = []; const res = { setHeader() {}, status() { return this; }, end() {} };
      await handleGo({ method: "GET", url: "/go", headers: { "user-agent": ${JSON.stringify(BROWSER_UA)} }, query: { u, subId1: "hotelshow-wicked", ...(person ? { ck: Date.now().toString(36) } : {}) } }, res,
        { store: async ev => { stored.push(ev); }, sourceOf: async () => "" }); return stored; };
    const h = ${JSON.stringify(LYCEUM)};
    const lines = byEvent => summaryLines({ site: { byEvent, goClicks: { bySource: [] } } }).filter(l => /Hotel/.test(l));
    console.log(JSON.stringify({ person: await run(h, true), ny: await run("https://www.stay22.com/allez/booking?address=Gershwin%20Theatre%2C%20New%20York", true), program: await run(h, false),
      ticket: await run("https://www.seatplan.com/london/wicked-tickets/", true), email: lines([{ event: "hotel_click", n: 3, visitors: 2 }]), none: lines([]) }));`);
  expect(r.person).toEqual([{ event: "hotel_click", page: "/go", city: "london", seller: "stay22", show: "hotelshow-wicked" }]);
  expect(r.ny[0].city).toBe("broadway");
  expect(r.program).toEqual([]);
  expect(r.ticket[0].event).toBe("go_click");
  expect(r.email).toEqual(["Hotel links opened (Booking.com): 3."]);
  expect(r.none).toEqual([]);
});

test("the dashboard's data script lists hotel clicks by show page and theatre", () => {
  test.skip(!LOCAL, CODE_ONLY);
  // (The query itself was checked on a real Postgres when it was written.)
  const q = inSite(`import { hotelClicksSql } from "./lib/events.js"; let text, vals;
    hotelClicksSql((s, ...v) => { text = s.join("?"); vals = v; return []; }, "2026-12-03T00:00:00Z"); console.log(JSON.stringify({ text, vals }));`);
  expect(q.text).toContain("event = 'hotel_click'");
  expect(q.vals).toEqual(["2026-12-03T00:00:00Z"]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-hotels-"));
  const run = (name, site) => {
    fs.writeFileSync(path.join(dir, name + ".json"), JSON.stringify({ kind: "mtp-daily", date: "2027-01-03", site }));
    execFileSync("python3", ["-I", path.join(ROOT, "scripts", "dashboard_data.py"), path.join(dir, name + ".json"), path.join(dir, name)], { stdio: ["ignore", "pipe", "pipe"] });
    const file = path.join(dir, name, "hotels.json");
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
  };
  expect(run("some", { hotelClicks: [
    { day: "2027-01-01", city: "london", show: "hotelshow-the-lion-king", n: 2, visitors: 1 },
    { day: "2027-01-02", city: "london", show: "hotelshow-the-lion-king", n: 1, visitors: 1 },
    { day: "2027-01-02", city: "broadway", show: "hotelplan-gershwin-theatre", n: 1, visitors: 1 }] })).toEqual([
    { id: "london-hotelshow-the-lion-king", where: "Show page", name: "The lion king", city: "London", clicks_30d: 3, people_30d: 2, clicks_yesterday: 1 },
    { id: "broadway-hotelplan-gershwin-theatre", where: "Finished plan", name: "Gershwin theatre", city: "New York", clicks_30d: 1, people_30d: 1, clicks_yesterday: 1 }]);
  // No clicks yet is an empty list; a report without the count leaves the dashboard's list alone.
  expect(run("none", { hotelClicks: [] })).toEqual([]);
  expect(run("older", {})).toBeNull();
});

test("a show that is on has one hotel link, under its tickets, if its theatre was tried; a closed show has none", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const r = inSite(`import fs from "node:fs"; import { renderShow } from "./lib/site-pages.js";
    import { readHotelPage, hotelPage } from "./lib/hotels.js";
    process.env.TICKETMASTER_API_KEY = "test";
    const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({}) });
    const now = Date.parse("2027-01-01T10:00:00Z"), out = [];
    for (const [city, file] of [["london", "london"], ["new-york", "broadway"]])
      for (const s of JSON.parse(fs.readFileSync("data/shows-" + file + ".json", "utf8")).shows) {
        const html = await renderShow(city, s.id, { fetchImpl, now, seatPlanPage: null });
        const links = [...html.replace(/&#39;/g, "'").matchAll(/href="\\/go\\?u=([^&"]*stay22[^&"]*)&amp;subId1=([^"]*)"/g)];
        out.push({ city, id: s.id, known: !!hotelPage(city, s.venue), closed: !!s.closed || !!(s.bookingUntil && s.bookingUntil < "2026-12-31"), n: links.length, sub: links[0]?.[2], address: links[0] && readHotelPage(decodeURIComponent(links[0][1]))?.address });
      }
    console.log(JSON.stringify(out));`);
  expect(r.length).toBeGreaterThan(80);
  for (const s of r) {
    // A theatre Show-Data Keeper adds later has no link until it is tried: that must not hold up its show data.
    expect(s.n, s.id).toBe(s.closed || !s.known ? 0 : 1);
    if (!s.n) continue;
    expect(s.sub).toBe(`hotelshow-${s.id}`);
    expect(s.address, s.id).toMatch(s.city === "london" ? /^[^,()·’]+, London$/ : /^[^,()·’]+, New York$/);
  }
  expect(r.filter(s => s.closed).length).toBeGreaterThan(0);
  expect(r.filter(s => s.n).length).toBeGreaterThan(80);
});

test("on a show page the hotel link comes after the ticket buttons, says it is an affiliate link, and fits a phone", async ({ page }) => {
  test.skip(!LOCAL, CODE_ONLY);
  const { html } = inSite(`import { renderShow } from "./lib/site-pages.js";
    process.env.TICKETMASTER_API_KEY = "test";
    const ev = (date, time) => ({ name: "Wicked", url: "https://www.ticketmaster.co.uk/w/event/" + date + time.replace(":", ""),
      dates: { start: { localDate: date, localTime: time + ":00", dateTime: date + "T" + time + ":00Z" }, status: { code: "onsale" } },
      priceRanges: [], _embedded: { venues: [{ name: "Apollo Victoria Theatre", city: { name: "London" } }] } });
    const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ _embedded: { events: [ev("2027-01-02", "14:30"), ev("2027-01-02", "19:30")] } }) });
    console.log(JSON.stringify({ html: await renderShow("london", "wicked", { fetchImpl, now: Date.parse("2027-01-01T10:00:00Z"), seatPlanPage: null }) }));`);
  expect(html.indexOf('id="hotels"')).toBeGreaterThan(html.indexOf('id="nextTickets"'));
  await page.setViewportSize({ width: 375, height: 800 });
  await page.setContent(html);
  const line = page.locator("#hotels");
  await expect(line).toHaveText("Hotels near this theatre ↗ on Booking.com · affiliate link");
  // Its own colour and icon, the same as in the finished plan (Yuval, 1 Jan 2027: "more visible").
  await expect(line.locator(".stay-icon svg")).toBeVisible();
  await expect(line).toHaveCSS("background-color", "rgb(227, 243, 242)");
  await expect(line.locator("a")).toHaveAttribute("rel", /sponsored/);
  await expect(line.locator("a")).toHaveAttribute("target", "_blank");
  const tickets = await page.locator("#nextTickets").boundingBox(), hotel = await line.boundingBox();
  expect(hotel.y).toBeGreaterThanOrEqual(tickets.y + tickets.height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("a person's tap on the show page's hotel link goes straight to Booking.com's search for that theatre", async ({ page, context }) => {
  test.setTimeout(LOCAL ? 60_000 : 120_000);
  for (const [href, address] of [["/london/wicked/", "Apollo Victoria Theatre, London"], ["/new-york/wicked/", "Gershwin Theatre, New York"]]) {
    await page.goto(href);
    const [tab] = await Promise.all([context.waitForEvent("page"), page.locator("#hotels a").click()]);
    const { url, viaContinuePage } = await reachSeller(tab);
    expect(viaContinuePage).toBe(false);
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe("https://www.stay22.com/allez/booking");
    expect(Object.fromEntries(u.searchParams)).toEqual({ aid: AID, address, adults: "2", campaign: "hotelshow_wicked" });
    await tab.close();
  }
});

test("a crawler never gets the hotel address", async ({ request }) => {
  const res = await apiGet(request, `/go?u=${encodeURIComponent(LYCEUM)}&nt=1`, { maxRedirects: 0, headers: { "user-agent": BROWSER_UA } });
  expect(res.status()).toBe(200);
  const html = await res.text();
  expect(html).toContain("Continue to Booking.com");
  expect(html).not.toContain(AID);
});

test("the privacy and terms pages say what a hotel link does", async ({ page }) => {
  await page.goto("/privacy/");
  await expect(page.locator("main")).toContainText("run through Stay22 (stay22.com)");
  await page.goto("/terms/");
  await expect(page.locator("main")).toContainText("Hotel links open Booking.com");
});

async function choose(page, slot) {
  await page.locator(`button.pc-slot.empty[data-slot="${slot}"]`).filter({ hasText: /Choose/ }).first().click();
  await page.locator("#pcList button.pick:not([disabled]):not(.selected)").filter({ visible: true }).first().click();
  for (const id of ["#duplicateYes", "#tightYes"]) if (await page.locator(id).isVisible().catch(() => false)) await page.locator(id).click();
  await expect(page.locator("#pcOverlay")).toBeHidden();
}

for (const city of ["london", "broadway"]) {
  test(`"Stay near your shows" (${city}): the trip's theatres, its dates, and one tap to Booking.com`, async ({ page, context }) => {
    test.setTimeout(LOCAL ? 60_000 : 360_000);
    await page.goto("/");
    await planFromStart(page, { city });
    await expect(page.locator("button.pc-slot").first()).toBeVisible({ timeout: SCHEDULE_WAIT });
    await choose(page, "matinee");
    await choose(page, "evening");
    await page.locator("#finishBtn").click();
    await page.locator("#finishYes").click();
    const box = page.locator("#stayBox");
    await expect(box).toBeVisible();
    await expect(box).toContainText("This is an affiliate link");
    // Its own colour, a filled button and the bed icon, the same as on the show pages.
    await expect(box.locator(".stay-icon svg")).toBeVisible();
    await expect(box).toHaveCSS("background-color", "rgb(227, 243, 242)");
    await page.mouse.move(0, 0); // the pointer may rest on the button, which is darker then
    await expect(box.locator("a")).toHaveCSS("background-color", "rgb(11, 107, 115)");
    // Right under the tickets, above the gift box.
    expect(await page.evaluate(() => document.getElementById("bookList").nextElementSibling.id)).toBe("stayBox");
    const trip = await page.evaluate(() => ({ start: state.start, end: state.end }));
    const nights = (Date.parse(trip.end) - Date.parse(trip.start)) / 864e5;
    await expect(box.locator(".stay-when")).toContainText(`${nights} night`);
    const select = box.locator("select");
    const last = (await select.count()) ? (await select.locator("option").allTextContents()).pop() : await box.locator(".stay-near b").textContent();
    if (await select.count()) {
      await select.selectOption(last);
      // The list is drawn again when links arrive or a show is marked as booked: the choice stays.
      await page.locator(".book-mark").first().click();
      await expect(select).toHaveValue(last);
    }
    const [tab] = await Promise.all([context.waitForEvent("page"), box.getByRole("link", { name: /See hotels on Booking\.com/ }).click()]);
    await expect(tab.getByText(STUB_TEXT).first()).toBeVisible();
    const q = new URL(tab.url()).searchParams;
    expect(new URL(tab.url()).hostname).toBe("www.stay22.com");
    expect(q.get("aid")).toBe(AID);
    expect(q.get("checkin")).toBe(trip.start);
    expect(q.get("checkout")).toBe(trip.end);
    expect(q.get("address")).toBe(`${last.replace(/’/g, "'").replace(/\s*\(.*?\)/g, "").replace(/^Kit Kat Club at the /, "")}, ${city === "london" ? "London" : "New York"}`);
    expect(q.get("campaign")).toMatch(/^hotelplan_[a-z0-9_]+$/);
    // No sideways scrolling in the panel, and nothing chosen means no box.
    expect(await box.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    await tab.close();
    await page.evaluate(() => { state.choices[state.city] = {}; mhRenderBookList(); });
    await expect(box).toHaveCount(0);
  });
}

test("\"Stay near your shows\": a split trip uses the dates of the part the show is in; a day trip has no box", async ({ page }) => {
  test.setTimeout(LOCAL ? 60_000 : 360_000);
  await page.goto("/");
  await planFromStart(page, { city: "london" });
  await expect(page.locator("button.pc-slot").first()).toBeVisible({ timeout: SCHEDULE_WAIT });
  const draw = (segments, date) => page.evaluate(([segments, date]) => {
    state.segments = segments; state.start = segments[0].start; state.end = segments.at(-1).end;
    state.choices.london = { [date]: { evening: { name: "Wicked", time: "19:30", venue: "London" } } };
    mhRenderBookList();
    const a = document.querySelector("#stayBox a"); return a ? new URL(new URL(a.href).searchParams.get("u")).search : "";
  }, [segments, date]);
  const y = new Date().getUTCFullYear() + 1;
  const split = [{ start: `${y}-05-03`, end: `${y}-05-05` }, { start: `${y}-05-20`, end: `${y}-05-24` }];
  expect(await draw(split, `${y}-05-21`)).toBe(`?address=Apollo%20Victoria%20Theatre%2C%20London&checkin=${y}-05-20&checkout=${y}-05-24`);
  expect(await draw([{ start: `${y}-05-03`, end: `${y}-05-03` }], `${y}-05-03`)).toBe("");
});

test("\"Stay near your shows\": a long theatre name in the list never makes the panel slide sideways", async ({ page }) => {
  // Live on 2 Jan 2027, iPhone Safari only: it counts the whole name of a chosen long theatre, 82px past the box.
  test.setTimeout(LOCAL ? 60_000 : 360_000);
  await page.goto("/");
  await planFromStart(page, { city: "london" });
  await expect(page.locator("button.pc-slot").first()).toBeVisible({ timeout: SCHEDULE_WAIT });
  await page.locator("#finishBtn").click();
  await page.locator("#finishYes").click();
  const y = new Date().getUTCFullYear() + 1;
  await page.evaluate(y => {
    state.segments = [{ start: `${y}-05-03`, end: `${y}-05-06` }]; state.start = `${y}-05-03`; state.end = `${y}-05-06`;
    state.choices.london = { [`${y}-05-03`]: { evening: { name: "Cabaret", time: "19:30", venue: "London" } }, [`${y}-05-04`]: { evening: { name: "Wicked", time: "19:30", venue: "London" } } };
    mhRenderBookList();
  }, y);
  const box = page.locator("#stayBox");
  await expect(box.locator("select")).toBeVisible();
  await expect(box.locator("select")).toHaveValue(/^Kit Kat Club at the Playhouse Theatre/);
  expect(await box.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  expect(await box.evaluate(e => { const m = e.closest(".modal"); return m.scrollWidth - m.clientWidth; })).toBeLessThanOrEqual(0);
});
