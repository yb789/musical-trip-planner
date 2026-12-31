// /london/step-free-seats/ and /new-york/step-free-seats/ (30 Dec 2026, Yuval's "do it"): how many steps lead to each level of the
// West End and (same day, his "yes") Broadway theatres, which seats are step-free, where the lift goes and who to call. Wrong access
// facts can hurt people, so the tests check that every theatre names its own page, the day it was
// read and a phone number, and that the show pages lead to the right theatre.
//
// The first tests read the site's code (local copy only). The last ones open the real pages.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", maxBuffer: 32e6, stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";

test("every theatre has its own source, a checked date, a phone number and levels", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const list = inSite(`import { THEATRES } from "./lib/theatre-access.js"; console.log(JSON.stringify(THEATRES));`);
  expect(list.length).toBeGreaterThan(30);
  expect(new Set(list.map(t => t.id)).size).toBe(list.length);
  for (const t of list) {
    expect(t.url, t.name).toMatch(/^https:\/\//);
    // Never a ticket seller's or a seat-review site's page.
    expect(t.url, t.name).not.toMatch(/londontheatredirect|seatplan|ticketmaster|londontheatre\.co\.uk|londonboxoffice/);
    expect(t.checked, t.name).toMatch(/^20\d\d-\d\d-\d\d$/);
    expect(t.phone, t.name).toMatch(/^0[\d ]{10,13}$/);
    expect(t.levels.length, t.name).toBeGreaterThan(0);
    for (const [name, n, note] of t.levels) { expect(name).toBeTruthy(); expect(n === null || Number.isInteger(n), `${t.name} ${name}`).toBe(true); if (n === null) expect(note, `${t.name} ${name}`).toBeTruthy(); }
    expect(["level", "lift", "ask"]).toContain(t.way);
    expect(!!t.stepFree, t.name).toBe(t.way !== "ask");
  }
});

test("the page lists each theatre and the guide's shows, and show pages link to their theatre", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const r = inSite(`import { renderStepFree, renderCity, renderShow, guide, isPastBooking, sitemapXml } from "./lib/site-pages.js";
    import { THEATRES, theatreFor } from "./lib/theatre-access.js";
    const live = guide("london").filter(g => !g.closed && !isPastBooking(g));
    const known = live.find(g => theatreFor(g.venue)), other = live.find(g => !theatreFor(g.venue));
    const html = async g => { const x = g && await renderShow("london", g.id, { perfs: [] }); return x ? (x.html || x) : ""; };
    console.log(JSON.stringify({ page: renderStepFree("london"), ids: THEATRES.map(t => t.id),
      live: live.map(g => ({ id: g.id, venue: g.venue, t: theatreFor(g.venue)?.id || "" })), ldn: renderCity("london"), nyc: renderCity("new-york"),
      known: { t: theatreFor(known.venue).id, html: await html(known) }, other: await html(other),
      curly: [theatreFor("Wyndham's Theatre")?.id, theatreFor("Wyndham’s Theatre")?.id, theatreFor("Judi Dench Theatre")?.id, theatreFor("")],
      sitemap: sitemapXml("2026-12-31") }));`);
  for (const id of r.ids) expect(r.page).toContain(`class="card theatre" id="${id}"`);
  const table = r.page.split('id="shows"')[1].split("</table>")[0];
  for (const g of r.live) {
    if (g.t) expect(table, g.id).toContain(`href="/london/${g.id}/"`);
    else expect(table, g.id).not.toContain(`href="/london/${g.id}/"`);
  }
  expect(r.curly).toEqual(["wyndhams", "wyndhams", "shaftesbury", null]);
  // The page never promises: it sends people to the theatre, and shows how old each source is.
  expect(r.page).toContain("Confirm before you book if access matters to you.");
  expect(r.page.match(/The theatre's own access page/g).length).toBe(r.ids.length);
  expect(r.page).not.toMatch(/undefined|NaN|\[object/);
  // Two facts people could get badly wrong: the Savoy's and the Apollo Victoria's stalls.
  expect(r.page).toContain("<b>Stalls:</b> 75 steps, down; no lift");
  expect(r.page).toContain("<b>Stalls:</b> 33 steps, down; there is no lift to the Stalls");
  expect(r.known.html).toContain(`href="/london/step-free-seats/#${r.known.t}"`);
  if (r.other) expect(r.other).not.toContain("/london/step-free-seats/#");
  expect(r.ldn).toContain('href="/london/step-free-seats/"');
  expect(r.nyc).toContain('href="/new-york/step-free-seats/"');
  expect(r.sitemap).toContain("<loc>https://musicaltripplanner.com/london/step-free-seats/</loc>");
});

test("/london/step-free-seats/ opens, fits the screen, and a show leads to its theatre", async ({ page }) => {
  const res = await page.goto("/london/step-free-seats/");
  expect(res.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Stairs, lifts and step-free seats in West End theatres");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  const theatre = page.locator('#shows ~ .card table a[href^="#"]').first();
  const id = (await theatre.getAttribute("href")).slice(1);
  await theatre.click();
  await expect(page.locator(`#${id}`)).toBeInViewport();
  await expect(page.locator(`#${id} a[href^="tel:+44"]`)).toBeVisible();
});

// Broadway. Its entries follow the same rules, with American phone numbers.
test("every New York theatre has its own source, a checked date, a phone number and levels", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const list = inSite(`import { NY_THEATRES } from "./lib/theatre-access-ny.js"; console.log(JSON.stringify(NY_THEATRES));`);
  expect(list.length).toBeGreaterThan(35);
  expect(new Set(list.map(t => t.id)).size).toBe(list.length);
  for (const t of list) {
    expect(t.url, t.name).toMatch(/^https:\/\//);
    // Never a ticket seller's or a seat-review site's page (us.atgtickets.com is the theatres' owner).
    expect(t.url, t.name).not.toMatch(/seatplan|ticketmaster|telecharge|seatgeek|broadway\.com|headout|newyorktheatreguide/);
    expect(t.checked, t.name).toMatch(/^20\d\d-\d\d-\d\d$/);
    expect(t.phone, t.name).toMatch(/^\d{3}-\d{3}-\d{4}$/);
    expect(t.levels.length, t.name).toBeGreaterThan(0);
    for (const [name, n, note] of t.levels) { expect(name).toBeTruthy(); expect(n === null || Number.isInteger(n), `${t.name} ${name}`).toBe(true); if (n === null) expect(note, `${t.name} ${name}`).toBeTruthy(); }
    expect(["level", "lift", "ask", "none"]).toContain(t.way);
    if (t.way !== "ask") expect(t.stepFree, t.name).toBeTruthy();
  }
});

test("the Broadway page lists each theatre and show, and names shared by both cities do not mix", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const r = inSite(`import { renderStepFree, renderShow, guide, isPastBooking, sitemapXml } from "./lib/site-pages.js";
    import { NY_THEATRES } from "./lib/theatre-access-ny.js";
    import { theatreFor } from "./lib/theatre-access.js";
    const ny = v => theatreFor(v, "new-york");
    const live = guide("new-york").filter(g => !g.closed && !isPastBooking(g));
    const known = live.find(g => ny(g.venue));
    const x = await renderShow("new-york", known.id, { perfs: [] });
    console.log(JSON.stringify({ page: renderStepFree("new-york"), ids: NY_THEATRES.map(t => t.id),
      live: live.map(g => ({ id: g.id, venue: g.venue, off: !!g.offBroadway, t: ny(g.venue)?.id || "" })),
      known: { t: ny(known.venue).id, html: x.html || x },
      shared: ["Lyric Theatre", "Lyceum Theatre", "Palace Theatre"].map(v => [theatreFor(v)?.phone, ny(v)?.phone]),
      names: [ny("Eugene O'Neill Theatre")?.id, ny("Stage 42 · Off-Broadway")?.id, ny("Vivian Beaumont Theater (Lincoln Center)")?.id, ny("Savoy Theatre")],
      sitemap: sitemapXml("2026-12-31") }));`);
  for (const id of r.ids) expect(r.page).toContain(`class="card theatre" id="${id}"`);
  const table = r.page.split('id="shows"')[1].split("</table>")[0];
  for (const g of r.live) if (g.t) expect(table, g.id).toContain(`href="/new-york/${g.id}/"`);
  // Most Broadway shows lead to a theatre here. (Not all: a new venue must not block the show data.)
  const broadway = r.live.filter(g => !g.off);
  expect(broadway.filter(g => g.t).length).toBeGreaterThan(broadway.length * 0.8);
  for (const [london, ny] of r.shared) { expect(london).toBeTruthy(); expect(ny).toBeTruthy(); expect(london).not.toBe(ny); }
  expect(r.names).toEqual(["eugene-oneill", "stage-42", "vivian-beaumont", null]);
  expect(r.page).toContain("Confirm before you book if access matters to you.");
  expect(r.page).not.toMatch(/undefined|NaN|\[object|\+44/);
  // Facts people could get badly wrong.
  expect(r.page).toContain("<b>Mezzanine:</b> 51 steps, up, in three flights; no elevator");
  expect(r.page).toContain("in rows A to K only; stairs to every row behind them");
  expect(r.known.html).toContain(`href="/new-york/step-free-seats/#${r.known.t}"`);
  expect(r.sitemap).toContain("<loc>https://musicaltripplanner.com/new-york/step-free-seats/</loc>");
});

test("/new-york/step-free-seats/ opens, fits the screen, and a show leads to its theatre", async ({ page }) => {
  const res = await page.goto("/new-york/step-free-seats/");
  expect(res.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Stairs, elevators and step-free seats in Broadway theatres");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  const theatre = page.locator('#shows ~ .card table a[href^="#"]').first();
  const id = (await theatre.getAttribute("href")).slice(1);
  await theatre.click();
  await expect(page.locator(`#${id}`)).toBeInViewport();
  await expect(page.locator(`#${id} a[href^="tel:+1"]`)).toBeVisible();
});

test("the planner knows the same theatres as the pages", async ({ page }) => {
  await page.goto("/");
  const got = await page.evaluate(() => [["london", "Lyric Theatre"], ["broadway", "Lyric Theatre"], ["broadway", "Eugene O'Neill Theatre"], ["broadway", "Stage 42 · Off-Broadway"], ["london", "Noël Coward Theatre"], ["broadway", "Broadway, New York"], ["london", ""]].map(([c, v]) => window.mhSeatInfo(c, v)));
  expect(got).toEqual(["/london/step-free-seats/#lyric", "/new-york/step-free-seats/#lyric", "/new-york/step-free-seats/#eugene-oneill", "/new-york/step-free-seats/#stage-42", "/london/step-free-seats/#noel-coward", "", ""]);
});

// Yuval, 30 Dec 2026: "Where to sit" sounded like help with choosing the best seat. The pages are only
// about stairs and access, and the first address still leads to them.
test("the old where-to-sit address leads to the page, which is about stairs and not about the best seats", async ({ page, request }) => {
  for (const city of ["london", "new-york"]) {
    const old = await request.get(`/${city}/where-to-sit/`, { maxRedirects: 0 });
    expect(old.status()).toBe(301);
    expect(old.headers().location).toBe(`/${city}/step-free-seats/`);
    await page.goto(`/${city}/where-to-sit/`);
    await expect(page).toHaveURL(new RegExp(`/${city}/step-free-seats/$`));
    await expect(page.locator("main, body").first()).not.toContainText(/where to sit|see faces|long legs|best seats/i);
  }
});
