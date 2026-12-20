// Plays that London Box Office lists on a day page must reach the planner and the day pages
// (20 Dec 2026). A Reddit reader noticed that /london/christmas-eve/ left out Witness for the
// Prosecution and The Cherry Orchard, which both play on 24 Dec 2026:
// - London Box Office calls the first "Witness for the Prosecution by Agatha Christie", a name the
//   show list did not know, so the day's listing dropped it;
// - The Cherry Orchard (Harold Pinter Theatre, until 9 Jan 2027) was not in the show list at all,
//   and plays London Box Office lists are kept only when the show list knows them.
//
// The test feeds the site's London schedule reader a small London Box Office day page in the shape
// it has on the real site (one block per show, with data-name and data-categories), with no other
// source reachable, and checks the Christmas Eve page built from the result. Local copy only: it runs
// the site's code with the site's packages.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));

test("plays London Box Office lists under its own names reach the Christmas Eve page", () => {
  test.skip(!LOCAL, "checks the site's code; runs with the local copy, where the site's packages are installed");
  const r = inSite(`
    const block = (name, venue, cats, time, hour) => \`<div data-name="\${name}" data-categories="\${cats}" class="listitem">
      <div><h3><a href="https://www.londonboxoffice.co.uk/x-tickets">\${name}</a></h3>
      <p class="loc mo">\${venue}</p><span class="from do">Tickets from <strong>£25.00</strong></span>
      <div>Playing at: \${venue} Performances <p><strong>\${time}</strong> <span class="from">from <strong>£25.00</strong></span>
      <a href="/search/day/x-tickets/2026/12/24/2/\${hour}">Book</a></p></div></div></div>\`;
    const day = "<html><body>" + [
      block("Witness for the Prosecution by Agatha Christie", "London County Hall", "immer hs p fring wef night", "1:00 PM", 13),
      block("The Cherry Orchard", "Harold Pinter Theatre", "p last wn", "2:30 PM", 14),
      block("My Neighbour Totoro", "Gillian Lynne Theatre", "p fm wef", "2:00 PM", 14),
      block("Some Fringe Play Nobody Knows", "A Pub Theatre", "p fring", "3:00 PM", 15)
    ].join("") + "</body></html>";
    globalThis.fetch = async url => String(url).includes("londonboxoffice.co.uk/search/london-shows/2026/12/24/")
      ? new Response(day, { status: 200 })
      : new Response("<html><main></main></html>", { status: String(url).includes("londontheatre.co.uk") ? 200 : 404 });
    console.error = () => {};
    const handler = (await import("./api/schedule.js")).default;
    const { renderHolidayDay } = await import("./lib/site-pages.js");
    let body = "", status = 0;
    const res = { status(s) { status = s; return res; }, setHeader() { return res; }, end(t) { body = t; return res; } };
    await handler({ method: "GET", query: { city: "london", start: "2026-12-24", end: "2026-12-24" } }, res);
    const j = JSON.parse(body);
    const data = { start: j.start, end: j.end, refreshedAt: j.refreshedAt, shows: j.shows, schedule: j.schedule };
    const page = renderHolidayDay("london", "christmas-eve", data, { now: new Date("2026-12-20T10:00:00Z"), spShows: [] });
    console.log(JSON.stringify({ status, day: j.schedule["2026-12-24"].map(x => x.slice(0, 2)), page }));`);
  expect(r.status).toBe(200);
  // The schedule carries each play under the show list's own title, at its real start time.
  expect(r.day).toEqual(expect.arrayContaining([["Witness for the Prosecution", "13:00"], ["The Cherry Orchard", "14:30"], ["My Neighbour Totoro", "14:00"]]));
  // A play the show list doesn't know is still left out (fringe and pub shows), as before.
  expect(r.day.map(x => x[0])).not.toContain("Some Fringe Play Nobody Knows");
  // The Christmas Eve page lists all three, linked to their show pages, with their start times.
  const matinees = (r.page.split('id="matinees"')[1] || "").split("</table>")[0];
  expect(matinees).toMatch(/href="\/london\/witness-for-the-prosecution\/"[^>]*>Witness for the Prosecution<\/a>[\s\S]*?1:00 pm/);
  expect(matinees).toMatch(/href="\/london\/my-neighbour-totoro\/"[^>]*>My Neighbour Totoro<\/a>[\s\S]*?2:00 pm/);
  expect(matinees).toMatch(/href="\/london\/the-cherry-orchard\/"[^>]*>The Cherry Orchard<\/a>[\s\S]*?2:30 pm[\s\S]*?5:00 pm[\s\S]*?Harold Pinter Theatre/);
  // The Cherry Orchard gets its London Theatre Direct button, through /go.
  expect(matinees).toContain('href="/go?u=https%3A%2F%2Fwww.londontheatredirect.com%2Fplay%2Fthe-cherry-orchard-tickets&amp;subId1=holiday-the-cherry-orchard"');
});
