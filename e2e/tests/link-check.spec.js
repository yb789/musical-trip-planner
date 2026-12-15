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
});
