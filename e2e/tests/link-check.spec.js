// The nightly ticket-link check (lib/link-check.js). 15 Dec 2026: SeatPlan answered the robot with
// HTTP 202 for some New York date pages that open fine in a real browser; that counted as a failed
// link and sent visitors to the show page instead of the date. 202 is now "couldn't be checked",
// which never triggers the fallback. Code test only (local copy); nothing is fetched.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";

test.describe("nightly ticket-link check", () => {
  test("judges SeatPlan answers: 202 is not a broken link, 404 and wrong pages are", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { judgeSeatPlan } from "./lib/link-check.js";
      const url = "https://seatplan.com/new-york/midnight-tickets/tickets/16-dec-2026/7-30pm/";
      const page = (status, title, finalUrl = url) => ({ status, finalUrl, html: "<html><head><title>" + title + "</title></head></html>" });
      const j = p => judgeSeatPlan(p, url, "2026-12-16", "19:30").result;
      console.log(JSON.stringify({
        ok: j(page(200, "Midnight Tickets, 16 Dec 2026, 7:30pm | New York")),
        accepted202: j(page(202, "")),
        waf: j({ status: 200, finalUrl: url, html: "<script src='https://x.awswaf.com/challenge.js'></script>" }),
        refused: j(page(403, "")),
        notFound: j(page(404, "Not Found - SeatPlan")),
        otherDate: j(page(200, "Midnight Tickets, 17 Dec 2026, 7:30pm | New York")),
        redirected: j(page(200, "Midnight Tickets | New York", "https://seatplan.com/new-york/midnight-tickets/"))
      }));`);
    expect(r).toEqual({ ok: "ok", accepted202: "blocked", waf: "blocked", refused: "blocked", notFound: "fail", otherDate: "fail", redirected: "fail" });
  });

  // 20 Dec 2026: Paddington 23 Dec 7pm "failed" because SeatPlan had no tickets left from 23 Dec to
  // 12 Jan and sent the date link to the show page. That sent every Paddington click to the show
  // page, though the other dates' links worked. Now it is "soldout", which keeps the date links.
  test("a date SeatPlan has no tickets for is 'soldout', not a broken link", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { judgeSeatPlan, countRows, linkCheckLines } from "./lib/link-check.js";
      const show = "https://seatplan.com/london/paddington-musical-tickets/";
      const url = show + "tickets/23-dec-2026/7-00pm/";
      const list = (...perfs) => "<title>Paddington The Musical Tickets</title>" + perfs.map(p => '<a href="/london/paddington-musical-tickets/tickets/' + p + '/">from</a>').join("");
      const j = html => judgeSeatPlan({ status: 200, finalUrl: show, html }, url, "2026-12-23", "19:00").result;
      const soldout = j(list("22-dec-2026/2-00pm", "13-jan-2027/7-00pm", "14-jan-2027/2-00pm"));
      const lc = { runAt: "2026-12-20T01:00Z", total: 2, counts: countRows([{ result: "ok" }, { result: "soldout" }]), failures: [] };
      console.log(JSON.stringify({
        soldout,
        sameDateOtherTime: j(list("23-dec-2026/2-00pm", "13-jan-2027/7-00pm")),
        noList: j(list()),
        onlyEarlier: j(list("21-dec-2026/7-00pm", "22-dec-2026/2-00pm")),
        otherShowPage: judgeSeatPlan({ status: 200, finalUrl: "https://seatplan.com/london/", html: list("13-jan-2027/7-00pm") }, url, "2026-12-23", "19:00").result,
        email: linkCheckLines(lc)[0]
      }));`);
    expect(r.soldout).toBe("soldout");
    expect(r.sameDateOtherTime).toBe("fail");
    expect(r.noList).toBe("fail");
    expect(r.onlyEarlier).toBe("fail");
    expect(r.otherShowPage).toBe("fail");
    expect(r.email).toContain("1 OK · 0 failed · 1 with no tickets left at SeatPlan");
  });
});
