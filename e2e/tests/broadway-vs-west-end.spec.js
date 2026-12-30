// "Broadway vs the West End" (30 Dec 2026): a page of findings that travel and theatre writers can
// quote and link to, counted from one fixed, dated week. A wrong number here would be repeated by
// others, so the first test counts everything again from the raw list, without the site's own counting.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, apiGet, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", maxBuffer: 2e7, stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";
const URL_ = "/guides/broadway-vs-west-end/";
const text = html => html.replace(/<style>[^]*?<\/style>/g, "").replace(/<[^>]+>/g, "").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");

test.describe("Broadway vs the West End", () => {
  test("every number on the page is right, counted again from the list of performances", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import fs from "node:fs"; import { THEATRE_WEEK } from "./lib/theatre-week-data.js"; import { renderGuide, renderGuidesIndex, renderRunningTimes, sitemapXml } from "./lib/site-pages.js";
      console.log(JSON.stringify({ data: THEATRE_WEEK, page: renderGuide("broadway-vs-west-end"), index: renderGuidesIndex(), rt: renderRunningTimes("london"), two: renderGuide("two-shows-one-day"), sitemap: sitemapXml("2026-12-30"),
        csv: fs.readFileSync("static/data/west-end-broadway-week-" + THEATRE_WEEK.week + ".csv", "utf8") }));`);
    const page = text(r.page.split("<main>")[1].split("</main>")[0]);
    // The comparison with the Broadway League's list was made by hand, for this week only.
    expect(r.data.week, "a new week needs a new comparison with broadway.org (CROSS_CHECK in lib/theatre-week.js)").toBe("2027-01-25");
    expect(page).toContain(`All ${r.data["new-york"].shows.length} shows have the same times there on all seven days`);
    const sundays = r.data.checks.map(w => w["new-york"].sunday);
    expect(page).toContain(`from ${Math.min(...sundays)} to ${Math.max(...sundays)} shows; the busiest is the Sunday before Martin Luther King Day`);
    expect(sundays.indexOf(Math.max(...sundays)), "the week that ends on Sunday 17 January").toBe(r.data.checks.findIndex(w => w.week === "2027-01-11"));
    const length = s => { const m = /^(\d+)h(?: (\d+)m)?/.exec(s.runtime); return m ? m[1] * 60 + Number(m[2] || 0) : 0; };
    const minute = t => t.split(":")[0] * 60 + Number(t.split(":")[1]);
    const shown = m => `${Math.floor(m / 60) - 12}:${String(m % 60).padStart(2, "0")} pm`;
    const count = c => {
      const shows = r.data[c].shows, all = shows.flatMap(s => s.perfs.map(([day, t]) => ({ s, day, at: minute(t), end: length(s) ? minute(t) + length(s) : 0 })));
      const showsOn = (day, eve) => new Set(all.filter(p => p.day === day && (p.at >= 1020) === eve).map(p => p.s.id)).size;
      const ends = all.filter(p => p.at >= 1020 && p.end).map(p => p.end).sort((a, b) => a - b);
      const sat = all.filter(p => p.at >= 1020 && p.end && p.day === 5).map(p => p.end);
      const share = l => `${Math.round(l.filter(e => e <= 1320).length / l.length * 100)}%`;
      return { n: shows.length, monEve: showsOn(0, true), sunEve: showsOn(6, true), wedMat: showsOn(2, false), thuMat: showsOn(3, false), sunMat: showsOn(6, false),
        byTen: share(ends), satByTen: share(sat), middle: ends[Math.floor((ends.length - 1) / 2)], last: ends[ends.length - 1],
        evenings: [0, 1, 2, 3, 4, 5, 6].map(d => showsOn(d, true)), matinees: [0, 1, 2, 3, 4, 5, 6].map(d => showsOn(d, false)) };
    };
    const L = count("london"), N = count("new-york");
    for (const c of ["london", "new-york"]) for (const s of r.data[c].shows) expect(s.perfs.length, s.title).toBeGreaterThanOrEqual(7);
    const pct = (a, b) => `${Math.round(a / b * 100)}%`;
    for (const words of [
      `On Sunday evening only ${L.sunEve} of ${L.n} West End shows play. On Monday evening only ${N.monEve} of ${N.n} Broadway shows do.`,
      `${L.sunEve} of ${L.n} West End shows (${pct(L.sunEve, L.n)}) have a Sunday evening performance. On Broadway it is ${N.sunEve} of ${N.n} (${pct(N.sunEve, N.n)}).`,
      `${N.monEve} of ${N.n} Broadway shows (${pct(N.monEve, N.n)}) play on Monday evening. In the West End it is ${L.monEve} of ${L.n} (${pct(L.monEve, L.n)}).`,
      `${N.byTen} of its evening performances end by about 10 pm, against ${L.byTen} in the West End.`,
      `${N.wedMat} Broadway shows have a Wednesday matinee and ${N.thuMat} a Thursday one. London splits them: ${L.wedMat} on Wednesday, ${L.thuMat} on Thursday.`,
      `${L.sunMat} West End shows have one that day`,
      `ends about ${shown(N.middle)} on Broadway and about ${shown(L.middle)} in the West End.`,
      `only ${N.satByTen} of Broadway's Saturday evening performances end by about 10 pm`,
      `about ${shown(N.last)} on Broadway`, `about ${shown(L.last)} in the West End`,
      `week of 25 to 31 January 2027`, `We read the listings on 30 December 2026`
    ]) expect(page).toContain(words);
    // The chart and the matinee table, day by day.
    const bars = [...r.page.matchAll(/<span class="wk-n"><b>(\d+)<\/b> of (\d+)/g)].map(m => [Number(m[1]), Number(m[2])]);
    expect(bars).toEqual([0, 1, 2, 3, 4, 5, 6].flatMap(d => [[L.evenings[d], L.n], [N.evenings[d], N.n]]));
    ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].forEach((d, i) => expect(r.page).toContain(`<tr><td>${d}</td><td>${L.matinees[i]}</td><td>${N.matinees[i]}</td></tr>`));
    // Shows in both cities: the usual evening start and finish of each.
    for (const s of r.data.london.shows) {
      const n = r.data["new-york"].shows.find(x => x.id === s.id);
      if (!n || !length(n) || !length(s)) continue;
      const row = r.page.split("Broadway: starts, ends about")[1].split("</table>")[0].split("<tr>").find(x => x.includes(`/london/${s.id}/`));
      for (const x of [s, n]) {
        const starts = x.perfs.map(p => p[1]).filter(t => t >= "17:00"), usual = starts.filter(t => row.includes(`${shown(minute(t))}, ${shown(minute(t) + length(x))}`));
        expect(usual.length, x.title).toBeGreaterThanOrEqual(starts.length / 2);
      }
    }
    // The file for download holds the same performances.
    const lines = r.csv.replace(/^\ufeff/, "").trim().split("\r\n").slice(1);
    expect(lines.length).toBe([...r.data.london.shows, ...r.data["new-york"].shows].reduce((a, s) => a + s.perfs.length, 0));
    // No commission in a public text that asks to be quoted; says what is not counted; can be found.
    expect(page).not.toMatch(/commission|affiliate/i);
    for (const x of [...r.data.london.leftOut, ...r.data["new-york"].leftOut]) expect(page).toContain(x.title);
    expect(r.page).toContain('"@type":"Dataset"');
    expect(r.page).not.toMatch(/undefined|NaN|noindex/);
    for (const html of [r.index, r.rt, r.two]) expect(html).toContain(`href="${URL_}"`);
    expect(r.sitemap).toContain(`<loc>https://musicaltripplanner.com${URL_}</loc>`);
  });

  test("the page opens, fits the screen, its links work and the file downloads", async ({ page, request }) => {
    // Four of the linked pages read the live schedule. On GitHub's machines the first such read of the
    // Broadway site can take over half a minute, and this file runs before any test has done it: opened
    // one after the other the links ran past the usual 60 seconds twice on 30 Dec 2026. So they are
    // opened four at a time (all at once would crowd Ticketmaster's five lookups a second), and the
    // test may take three minutes.
    test.setTimeout(180_000);
    const res = await page.goto(URL_);
    expect(res.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Broadway vs the West End: the quiet nights and the finish times");
    await expect(page.locator("#evenings .wk-fill").first()).toBeVisible();
    // Also on a narrow phone: the first version was 9px too wide at 390px while it fitted the test's phone.
    for (const width of [page.viewportSize().width, 390, 360]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px`).toBeLessThanOrEqual(0);
      const wide = await page.locator("main table, main .wk-cite").evaluateAll(els => els.filter(e => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth).length);
      expect(wide, `${width}px`).toBe(0);
    }
    const links = await page.locator('main a[href^="/"]').evaluateAll(as => [...new Set(as.map(a => a.getAttribute("href")))].filter(h => !h.includes("#") && !h.includes("?")));
    expect(links.length).toBeGreaterThan(10);
    const answers = [], waiting = [...links];
    const open = async () => { for (let href; (href = waiting.shift());) answers.push([href, (await apiGet(request, href, { timeout: 150_000 })).status()]); };
    await Promise.all([open(), open(), open(), open()]);
    expect(answers.length).toBe(links.length);
    expect(answers.filter(([, status]) => status !== 200), "links that don't open").toEqual([]);
    const csv = await apiGet(request, links.find(h => h.endsWith(".csv")));
    expect(await csv.text()).toContain("City,Show,Theatre");
  });
});
