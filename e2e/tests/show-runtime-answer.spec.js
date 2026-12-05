// "How long is <show>?" answered first (5 Dec 2026). Running-time searches reached the show pages
// often but were rarely clicked: "how long is wicked on broadway" 250 impressions and 1 click in 30
// days, Slam Frank 216, Other Desert Cities 203, Inter Alia 117 (Audience Researcher's report of
// 5 Dec 2026, from the weekly Search Console figures). The answer sat third in the description,
// after the matinee and evening times, and below the ticket box on the page. Now the description
// starts with the answer, and one line above the ticket box gives it on the page.
//
// Both tests check the site's code (local copy only: show pages read Ticketmaster live, so the
// page test uses a made-up Ticketmaster answer, as show-ticket-box.spec.js does).
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";

test.describe("running time answered first", () => {
  test("the search description starts with the running time", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { showMeta } from "./lib/site-pages.js";
      const c = { short: "NYC" };
      const now = Date.parse("2026-12-05T12:00:00Z");
      const mats = [{ time: "14:00", days: new Set(["Wednesday", "Saturday"]) }];
      const eves = [{ time: "19:00", days: new Set(["Tuesday", "Thursday"]) }];
      const wicked = { title: "Wicked", venue: "Gershwin Theatre", runtime: "2h 45m, 1 intermission" };
      const slam = { title: "Slam Frank", venue: "Studio Theatre", runtime: "1h 50m" };
      const unknown = { title: "New Show", venue: "Some Theatre" };
      console.log(JSON.stringify({
        wicked: showMeta({ show: wicked, c, venue: wicked.venue, mats, eves, mins: 165, now }).description,
        slam: showMeta({ show: slam, c, venue: slam.venue, eves, mins: 110, now }).description,
        noTimes: showMeta({ show: wicked, c, venue: wicked.venue, mins: 165, now }).description,
        unknown: showMeta({ show: unknown, c, venue: unknown.venue, mats, eves, now }).description,
      }));`);
    expect(r.wicked.startsWith("How long is Wicked? About 2 hours 45 minutes, including one intermission.")).toBe(true);
    // The times still follow, and the running time is not said twice.
    expect(r.wicked).toContain("Matinees Wed & Sat 2pm, ends ~4:45pm.");
    expect(r.wicked).not.toContain("Running time 2h 45m.");
    expect(r.slam.startsWith("How long is Slam Frank? About 1 hour 50 minutes.")).toBe(true);
    expect(r.noTimes.startsWith("How long is Wicked? About 2 hours 45 minutes, including one intermission.")).toBe(true);
    // No running time on file: no question it can't answer.
    expect(r.unknown).not.toContain("How long is");
    for (const d of Object.values(r)) expect(d.length).toBeLessThanOrEqual(300);
  });

  test("the show page answers it in one line above the ticket box", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderShow } from "./lib/site-pages.js";
      process.env.TICKETMASTER_API_KEY = "test";
      const now = Date.parse("2026-12-05T10:00:00Z");
      const ev = (date, time) => ({ name: "Wicked",
        url: "https://www.ticketmaster.co.uk/wicked/event/" + date + time.replace(":", ""),
        dates: { start: { localDate: date, localTime: time + ":00", dateTime: date + "T" + time + ":00Z" }, status: { code: "onsale" } },
        _embedded: { venues: [{ name: "Apollo Victoria Theatre", city: { name: "London" } }] } });
      const events = [ev("2026-12-09", "14:30"), ev("2026-12-09", "19:30")];
      const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ _embedded: { events } }) });
      const html = await renderShow("london", "wicked", { fetchImpl, now, seatPlanPage: null });
      const lede = (html.match(/<p class="rt-answer"[^>]*>[\\s\\S]*?<\\/p>/) || [""])[0];
      console.log(JSON.stringify({ lede, before: html.indexOf('class="rt-answer"') > -1 && html.indexOf('class="rt-answer"') < html.indexOf('<section class="card nexttix"'), box: html.includes('<section class="card nexttix"') }));`);
    expect(r.lede).toContain("How long is <span translate=\"no\">Wicked</span>?");
    expect(r.lede).toContain("About 2 hours 45 minutes, including one interval.");
    // Above the ticket box, but a single line, so the box stays at the top of the screen.
    expect(r.box).toBe(true);
    expect(r.before).toBe(true);
    expect(r.lede).not.toContain("<br");
  });
});
