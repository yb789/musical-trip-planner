// /london/where-to-sit/ (30 Dec 2026, Yuval's "do it"): how many steps lead to each level of the
// West End theatres, which seats are step-free, where the lift goes and who to call. Wrong access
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
  const r = inSite(`import { renderWhereToSit, renderCity, renderShow, guide, isPastBooking, sitemapXml } from "./lib/site-pages.js";
    import { THEATRES, theatreFor } from "./lib/theatre-access.js";
    const live = guide("london").filter(g => !g.closed && !isPastBooking(g));
    const known = live.find(g => theatreFor(g.venue)), other = live.find(g => !theatreFor(g.venue));
    const html = async g => { const x = g && await renderShow("london", g.id, { perfs: [] }); return x ? (x.html || x) : ""; };
    console.log(JSON.stringify({ page: renderWhereToSit("london"), ny: renderWhereToSit("new-york"), ids: THEATRES.map(t => t.id),
      live: live.map(g => ({ id: g.id, venue: g.venue, t: theatreFor(g.venue)?.id || "" })), ldn: renderCity("london"), nyc: renderCity("new-york"),
      known: { t: theatreFor(known.venue).id, html: await html(known) }, other: await html(other),
      curly: [theatreFor("Wyndham's Theatre")?.id, theatreFor("Wyndham’s Theatre")?.id, theatreFor("Judi Dench Theatre")?.id, theatreFor("")],
      sitemap: sitemapXml("2026-12-31") }));`);
  expect(r.ny).toBeNull();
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
  expect(r.known.html).toContain(`href="/london/where-to-sit/#${r.known.t}"`);
  if (r.other) expect(r.other).not.toContain("/london/where-to-sit/#");
  expect(r.ldn).toContain('href="/london/where-to-sit/"');
  expect(r.nyc).not.toContain("where-to-sit");
  expect(r.sitemap).toContain("<loc>https://musicaltripplanner.com/london/where-to-sit/</loc>");
});

test("/london/where-to-sit/ opens, fits the screen, and a show leads to its theatre", async ({ page }) => {
  const res = await page.goto("/london/where-to-sit/");
  expect(res.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Where to sit in West End theatres");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  const theatre = page.locator('#shows ~ .card table a[href^="#"]').first();
  const id = (await theatre.getAttribute("href")).slice(1);
  await theatre.click();
  await expect(page.locator(`#${id}`)).toBeInViewport();
  await expect(page.locator(`#${id} a[href^="tel:+44"]`)).toBeVisible();
});
