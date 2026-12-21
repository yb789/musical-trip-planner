// Shows that play on a day but that London Box Office's day page leaves out must still reach the
// schedule and the day pages (21 Dec 2026). /london/christmas-eve/ still missed My Neighbour Totoro
// after #187, and Jumpers, Christmas Carol Goes Wrong and The Snowman were missing too:
// - the day page was read for 2 tickets together ("/2"), which hides shows with only single seats
//   left (Christmas Carol Goes Wrong, The Snowman); it is now read for 1 ticket ("/1");
// - a play on sale but left off the day page (Jumpers) was never looked for: the month-calendar
//   fallback only looked at musicals; it now also looks at the plays on London Box Office's /plays
//   page that the show list knows;
// - a show sold out online on every date (My Neighbour Totoro) shows up nowhere; the show list can
//   now carry its times from the production's own calendar ("knownTimes").
//
// The test runs the site's London schedule reader with a made-up show list (two made-up plays, so
// the test never depends on a real show's dates) and made-up London Box Office pages, and checks
// the Christmas Eve page built from the result. Local copy only: it runs the site's own code.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

test("sold-out, single-seat and hidden plays reach the Christmas Eve page", () => {
  test.skip(!LOCAL, "checks the site's code; runs with the local copy, where the site's packages are installed");
  // A copy of the data folder with two made-up plays added; the site reads data/ from its working folder.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-soldout-"));
  fs.cpSync(path.join(ROOT, "data"), path.join(dir, "data"), { recursive: true });
  const file = path.join(dir, "data", "shows-london.json");
  const london = JSON.parse(fs.readFileSync(file, "utf8"));
  const base = { venue: "Test Theatre", kind: "play", status: "running", dates: "", vibes: [], audience: "adults", familiar: false, runtime: "2h 00m, 1 interval", blurb: "Test.", listen: "" };
  london.shows.push(
    { ...base, id: "test-sold-out-play", title: "Test Sold Out Play", match: ["testsoldoutplay"], knownTimes: { "2026-12-24": ["14:00"], "2026-12-25": ["14:00"] } },
    { ...base, id: "test-hidden-play", title: "Test Hidden Play", match: ["testhiddenplay"] },
    { ...base, id: "test-single-seats", title: "Test Single Seats", match: ["testsingleseats"] },
    { ...base, id: "test-live-wins", title: "Test Live Wins", match: ["testlivewins"], knownTimes: { "2026-12-24": ["19:00"] } }
  );
  fs.writeFileSync(file, JSON.stringify(london));
  const url = p => JSON.stringify(path.join(ROOT, p));
  let r;
  try {
    r = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", `
      const block = (name, slug, venue, time, hour) => \`<div data-name="\${name}" data-categories="p" class="listitem">
        <div><h3><a href="https://www.londonboxoffice.co.uk/\${slug}">\${name}</a></h3>
        <div>Playing at: \${venue} Performances <p><strong>\${time}</strong> <span class="from">from <strong>£25.00</strong></span>
        <a href="/search/day/\${slug}/2026/12/24/1/\${hour}">Book</a></p></div></div></div>\`;
      // One ticket: the show with single seats left is listed. Two tickets: it is not.
      const day1 = "<html><body>" + block("Test Single Seats", "test-single-seats-tickets", "Test Theatre", "1:00 PM", 13)
        + block("Test Live Wins", "test-live-wins-tickets", "Test Theatre", "3:00 PM", 15) + "</body></html>";
      // The /plays list links the hidden play's show page; its month calendar has 24 Dec at 14:30.
      const plays = "<html><body>" + ["Test Hidden Play", "A Play The Show List Does Not Know"].map(n =>
        \`<div data-name="\${n}" class="listitem"><a href="https://www.londonboxoffice.co.uk/\${n.toLowerCase().replace(/ /g, "-")}-tickets">\${n}</a></div>\`).join("") + "</body></html>";
      const cal = "<html><body>Playing at: Test Theatre When 23 December 19:30 From £30.00 24 December 14:30 From £30.00 25 December No online availability.</body></html>";
      const asked = [];
      globalThis.fetch = async u => {
        u = String(u); asked.push(u);
        if (u.endsWith("/search/london-shows/2026/12/24/1")) return new Response(day1, { status: 200 });
        if (u === "https://www.londonboxoffice.co.uk/plays") return new Response(plays, { status: 200 });
        if (u.includes("/search/month/test-hidden-play-tickets/2026/12/01/1")) return new Response(cal, { status: 200 });
        if (u.includes("/search/month/")) return new Response("<html><body>24 December No online availability.</body></html>", { status: 200 });
        return new Response("<html><main></main></html>", { status: u.includes("londontheatre.co.uk") || u.endsWith("/musicals") ? 200 : 404 });
      };
      console.error = () => {};
      const handler = (await import(${url("api/schedule.js")})).default;
      const { renderHolidayDay } = await import(${url("lib/site-pages.js")});
      let body = "", status = 0;
      const res = { status(s) { status = s; return res; }, setHeader() { return res; }, end(t) { body = t; return res; } };
      await handler({ method: "GET", query: { city: "london", start: "2026-12-24", end: "2026-12-24" } }, res);
      const j = JSON.parse(body);
      const data = { start: j.start, end: j.end, refreshedAt: j.refreshedAt, shows: j.shows, schedule: j.schedule };
      const page = renderHolidayDay("london", "christmas-eve", data, { now: new Date("2026-12-21T10:00:00Z"), spShows: [] });
      console.log(JSON.stringify({ status, day: j.schedule["2026-12-24"].map(x => x.slice(0, 2)), dates: Object.keys(j.schedule),
        kinds: Object.fromEntries(j.shows.map(s => [s.name, s.kind])), asked, page }));`],
      { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  expect(r.status).toBe(200);
  // The day page is read for one ticket.
  expect(r.asked).toContain("https://www.londonboxoffice.co.uk/search/london-shows/2026/12/24/1");
  expect(r.asked.some(u => /\/search\/london-shows\/.*\/2$/.test(u))).toBe(false);
  expect(r.day).toEqual(expect.arrayContaining([
    ["Test Single Seats", "13:00"],   // single seats left: on the one-ticket day page
    ["Test Hidden Play", "14:30"],    // on sale, off the day page: found through /plays + its calendar
    ["Test Sold Out Play", "14:00"],  // sold out online: its known time from the show list
    ["Test Live Wins", "15:00"]       // listed live: the live time is kept...
  ]));
  expect(r.day).not.toContainEqual(["Test Live Wins", "19:00"]); // ...and its known time is not added
  // A play the show list doesn't know is still left out; a known time outside the dates asked is not added.
  expect(r.day.map(x => x[0])).not.toContain("A Play The Show List Does Not Know");
  expect(r.dates).toEqual(["2026-12-24"]);
  expect(r.kinds["Test Hidden Play"]).toBe("play");
  expect(r.kinds["Test Sold Out Play"]).toBe("play");
  // The Christmas Eve page lists them, linked to their show pages, with their start times.
  const matinees = (r.page.split('id="matinees"')[1] || "").split("</table>")[0];
  expect(matinees).toMatch(/href="\/london\/test-single-seats\/"[^>]*>Test Single Seats<\/a>[\s\S]*?1:00 pm/);
  expect(matinees).toMatch(/href="\/london\/test-hidden-play\/"[^>]*>Test Hidden Play<\/a>[\s\S]*?2:30 pm/);
  expect(matinees).toMatch(/href="\/london\/test-sold-out-play\/"[^>]*>Test Sold Out Play<\/a>[\s\S]*?2:00 pm/);
});
