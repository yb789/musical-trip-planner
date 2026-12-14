// Turning Google views into clicks (14 Dec 2026, Yuval's yes to items 1–4 of the morning summary).
// The weekly SEO email listed 12 pages Google shows thousands of times a month at about position 8
// but that few people click (Wicked on Broadway: 5,374 impressions, 8 clicks in 28 days). The daily
// stats email counted 8,652 ticket clicks "by people" in 30 days, 8,238 of them with no source, against
// about 200 real ones in the last 7 days.
//
// 1. A show page's title opens with "How long is <show>?" and the answer from the show's own runtime.
// 2. A show closing soon says "Closes <date>" in the title, the description and near the top of the
//    page, with up to three similar shows that keep playing; a closed show's page offers them too.
// 3. The matinee page's title gives how many musicals have a matinee this week.
// 4. A /go click counts as a person's only if that visitor opened one of our pages that day.
//
// All are code checks (local copy only), with made-up dates and listings, so they never call
// Ticketmaster, SeatPlan or Impact.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";

test.describe("Google views into clicks", () => {
  test("show titles answer 'how long is <show>?' from the show's own running time", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { showMeta, CITIES, runtimeMinutes } from "./lib/site-pages.js";
      const now = Date.parse("2026-12-14T10:00:00Z");
      const mats = [{ time: "14:00", days: new Set(["Wednesday", "Saturday"]) }];
      const eves = [{ time: "19:00", days: new Set(["Tuesday", "Thursday"]) }];
      const m = (city, show) => showMeta({ show, c: CITIES[city], venue: show.venue, mats, eves, mins: runtimeMinutes(show.runtime), now });
      console.log(JSON.stringify({
        wicked: m("new-york", { title: "Wicked", venue: "Gershwin Theatre", runtime: "2h 45m, 1 intermission" }),
        hamilton: m("london", { title: "Hamilton", venue: "Victoria Palace Theatre", runtime: "2h 45m, 1 interval" }),
        six: m("new-york", { title: "SIX", venue: "Lena Horne Theatre", runtime: "1h 20m, no intermission" }),
        off: m("new-york", { title: "Slam Frank", venue: "Studio", runtime: "1h 50m", offBroadway: true }),
        jcs: m("london", { title: "Jesus Christ Superstar", venue: "Theatre Royal Drury Lane", runtime: "2h 00m, 1 interval" }),
        closing: m("london", { title: "High School Musical", venue: "Troubadour", runtime: "2h 20m, 1 interval", limitedRun: true, bookingUntil: "2027-01-03" }),
        later: m("london", { title: "Far Show", venue: "X", runtime: "2h 20m, 1 interval", limitedRun: true, bookingUntil: "2027-06-03" }),
        openEnded: m("london", { title: "Long Show", venue: "X", runtime: "2h 20m, 1 interval", bookingUntil: "2027-01-03" }),
        twoPart: m("london", { title: "Two Parter", venue: "X", runtime: "5h 30m, 2 intervals", parts: 2 }),
        noRuntime: m("london", { title: "New Show", venue: "X" })
      }));`);
    expect(r.wicked.title).toBe("How Long Is Wicked on Broadway? 2h 45m, 1 Intermission · Show Times");
    expect(r.hamilton.title).toBe("How Long Is Hamilton in London? 2h 45m, 1 Interval · Show Times");
    expect(r.six.title).toBe("How Long Is SIX on Broadway? 1h 20m, No Intermission · Show Times");
    expect(r.off.title).toBe("How Long Is Slam Frank in New York? 1h 50m · Show Times");
    expect(r.jcs.title).toBe("How Long Is Jesus Christ Superstar in London? 2h, 1 Interval · Show Times");
    // The answer comes before Google's cut (about 60 characters) for an ordinary title.
    expect(r.wicked.title.indexOf("2h 45m")).toBeLessThan(60);
    // Closing within 60 days: in the title and right after the answer in the description.
    expect(r.closing.title).toBe("How Long Is High School Musical in London? 2h 20m, 1 Interval · Closes 3 Jan");
    expect(r.closing.description.startsWith("How long is High School Musical? About 2 hours 20 minutes, including one interval. Closes 3 Jan 2027.")).toBe(true);
    // A limited run ending later, or an open-ended show's booking horizon, is not a closing notice.
    expect(r.later.title).not.toContain("Closes");
    expect(r.openEnded.title).not.toContain("Closes");
    expect(r.openEnded.description).not.toContain("Closes");
    // Two-part plays and shows without a running time keep the old title (it can't promise an answer).
    expect(r.twoPart.title).toBe("Two Parter Matinee, Finish & Running Times (Dec 2026) · London");
    expect(r.noRuntime.title).toBe("New Show Matinee & Evening Times (Dec 2026) · London");
    for (const x of Object.values(r)) expect(x.description.length).toBeLessThanOrEqual(300);
  });

  test("a show closing soon says so near the top and suggests similar shows that keep playing", () => {
    test.skip(!LOCAL, CODE_ONLY);
    // Any limited run in the London guide that still has a closing date ahead, seen ten days before it.
    const r = inSite(`import { renderShow, similarShows, guide, kindOf } from "./lib/site-pages.js";
      process.env.TICKETMASTER_API_KEY = "test";
      const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({}) });
      const today = new Date().toISOString().slice(0, 10);
      const all = guide("london");
      const show = all.find(g => g.limitedRun && g.bookingUntil && g.bookingUntil > today && !g.closed && g.status !== "upcoming" && g.parts !== 2 && similarShows("london", g, { now: Date.parse(g.bookingUntil + "T10:00:00Z") - 10 * 86400000 }).length);
      const now = Date.parse(show.bookingUntil + "T10:00:00Z") - 10 * 86400000;
      const alts = similarShows("london", show, { now });
      const html = await renderShow("london", show.id, { fetchImpl, now, seatPlanPage: null });
      const far = await renderShow("london", show.id, { fetchImpl, now: Date.parse(show.bookingUntil + "T10:00:00Z") - 120 * 86400000, seatPlanPage: null });
      const card = (html.match(/<div class="card closing"[\\s\\S]*?<\\/div>/) || [""])[0];
      console.log(JSON.stringify({ show: { id: show.id, title: show.title, until: show.bookingUntil, vibes: show.vibes || [], audience: show.audience || "", kind: kindOf(show) },
        alts: alts.map(g => ({ id: g.id, until: g.limitedRun ? g.bookingUntil : "", closed: !!g.closed, status: g.status, vibes: g.vibes || [], audience: g.audience || "", kind: kindOf(g) })),
        card, title: (html.match(/<title>(.*?)<\\/title>/) || [])[1], farCard: far.includes('class="card closing"') }));`);
    expect(r.alts.length).toBeGreaterThan(0);
    expect(r.alts.length).toBeLessThanOrEqual(3);
    for (const a of r.alts) {
      expect(a.id).not.toBe(r.show.id);
      expect(a.closed).toBe(false);
      expect(a.status).not.toBe("upcoming");
      expect(a.kind).toBe(r.show.kind);
      // Still playing well after this show's last performance.
      if (a.until) expect(a.until > r.show.until).toBe(true);
      // Similar: a shared vibe or the same audience.
      expect(a.vibes.some(v => r.show.vibes.includes(v)) || (r.show.audience && a.audience === r.show.audience)).toBe(true);
    }
    expect(r.card).toContain("days from now");
    expect(r.card).toMatch(/<b>Closing \d+ \w{3}\.<\/b>/);
    for (const a of r.alts) expect(r.card).toContain(`href="/london/${a.id}/"`);
    expect(r.card).toContain('href="/london/closing-soon/"');
    expect(r.title).toMatch(/· Closes \d+ \w{3}$/);
    // Four months ahead it is not "closing soon" yet.
    expect(r.farCard).toBe(false);
  });

  test("a closed show's page offers similar shows playing now", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderShow, guide } from "./lib/site-pages.js";
      process.env.TICKETMASTER_API_KEY = "test";
      const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({}) });
      const show = guide("london").find(g => g.limitedRun && g.bookingUntil && !g.closed && g.status !== "upcoming" && g.parts !== 2 && (g.vibes || []).length);
      // The day after its last performance (the page uses the real date for "has passed", so pretend the
      // guide marks it closed).
      show.closed = true;
      const html = await renderShow("london", show.id, { fetchImpl, now: Date.parse(show.bookingUntil + "T10:00:00Z") + 86400000, seatPlanPage: null });
      delete show.closed;
      const card = (html.match(/<div class="card closing"[\\s\\S]*?<\\/div>/) || [""])[0];
      console.log(JSON.stringify({ id: show.id, card }));`);
    expect(r.card).toContain("This show has closed.");
    expect(r.card).toContain("Similar shows playing now:");
    expect(r.card).not.toContain(`href="/london/${r.id}/"`);
  });

  test("the matinee page's title gives the answer", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderMatinees } from "./lib/site-pages.js";
      const schedule = {};
      for (let i = 0; i < 7; i++) {
        const d = new Date(Date.parse("2027-02-08T12:00:00Z") + i * 86400000).toISOString().slice(0, 10);
        const wedSat = [2, 5].includes(i);
        schedule[d] = ["Wicked", "Hamilton", "The Lion King"].flatMap(n => (wedSat ? ["14:00", "19:00"] : ["19:00"]).map(t => [n, t]));
      }
      const data = { start: "2027-02-08", end: "2027-02-14", refreshedAt: "2027-02-08T00:00:00Z", shows: [], schedule };
      console.log(JSON.stringify({ html: renderMatinees("new-york", data, { week: "" }) }));`);
    expect(r.html).toMatch(/<title>Broadway Matinees This Week \(8–14 Feb\): 3 Musicals, Most on (Wednesdays|Saturdays)<\/title>/);
  });

  test("ticket clicks count as people's only when the visitor opened a page that day", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { goClicksBySourceSql } from "./lib/events.js"; import { summaryLines } from "./lib/daily-report.js";
      let text = "";
      goClicksBySourceSql((strings) => { text = strings.join("?"); return Promise.resolve([]); }, "2026-11-14T00:00:00Z");
      const site = { goClicks: { bySource: [{ event: "go_click", seller: "seatplan", city: "london", source: "show", n: 200 }, { event: "go_bot", seller: "ticketmaster", city: "broadway", source: "show", n: 25830 }],
        byShow: [], byVisitorSource: [], noPage: 8452 } };
      console.log(JSON.stringify({ text, lines: summaryLines({ site }), old: summaryLines({ site: { goClicks: { bySource: site.goClicks.bySource, byShow: [] } } }) }));`);
    // The source query keeps only clicks by visitors with a page view in the same window.
    expect(r.text).toContain("WITH seen AS (SELECT DISTINCT day_hash FROM events WHERE event = 'pageview'");
    expect(r.text).toContain("AND g.day_hash IN (SELECT day_hash FROM seen)");
    expect(r.lines).toContain("Ticket link clicks through /go: 200 by people, 25,830 by bots (8,452 of them with a browser's signs but no page of ours opened).");
    // An older report without the new count keeps its old line.
    expect(r.old).toContain("Ticket link clicks through /go: 200 by people, 25,830 by bots.");
  });
});
