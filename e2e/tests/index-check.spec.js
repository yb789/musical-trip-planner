// The nightly Google and Bing check (10 Dec 2026, lib/index-check.js, /api/stats?report=index):
// Search Console's record of the sitemap (resubmitted when Google hasn't read it for a week), up to
// 60 sitemap pages a night checked with the URL Inspection API, and new or changed pages sent to
// IndexNow (Bing and others). The daily email gets a "Google and Bing" section.
//
// The code tests run the check with made-up answers from Google and IndexNow (nothing is sent; local
// copy only). The last test asks the site being tested for its IndexNow key file.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, apiGet, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";
const KEY = "677132482bd645758a158e9fe221f663";

test.describe("nightly Google and Bing check", () => {
  test("reads the sitemap record, checks pages, resubmits a stale sitemap and pings IndexNow", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { generateKeyPairSync } from "node:crypto";
      import { runIndexCheck, indexSummary, indexCheckLines } from "./lib/index-check.js";
      import { sitemapEntries } from "./lib/site-pages.js";
      const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
      process.env.GSC_SERVICE_ACCOUNT = JSON.stringify({ client_email: "x@y.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) });
      const now = Date.parse("2026-12-10T01:40:00Z");
      const calls = [];
      const answer = (status, body) => ({ ok: status < 300, status, text: async () => JSON.stringify(body) });
      const fetchImpl = async (url, init = {}) => {
        const body = init.body && typeof init.body === "string" ? init.body : "";
        calls.push({ url, method: init.method || "GET", body, auth: (init.headers || {}).Authorization || "" });
        if (url.startsWith("https://oauth2.googleapis.com/token")) return answer(200, { access_token: "tok" });
        if (url.endsWith("/sitemaps")) return answer(200, { sitemap: [{ path: "https://musicaltripplanner.com/sitemap.xml", lastDownloaded: "2026-11-25T08:00:00Z", errors: "0", warnings: "1", contents: [{ submitted: "150" }] }] });
        if (url.includes("/sitemaps/") && init.method === "PUT") return answer(403, { error: "User does not have sufficient permission" });
        if (url.includes("urlInspection")) {
          const u = JSON.parse(body).inspectionUrl;
          return u.endsWith("/new-york/wanted/")
            ? answer(200, { inspectionResult: { indexStatusResult: { verdict: "NEUTRAL", coverageState: "Discovered - currently not indexed" } } })
            : answer(200, { inspectionResult: { indexStatusResult: { verdict: "PASS", coverageState: "Submitted and indexed", lastCrawlTime: "2026-12-08T10:00:00Z" } } });
        }
        if (url === "https://api.indexnow.org/indexnow") return answer(200, {});
        return answer(404, {});
      };
      const res = await runIndexCheck({ now, fetchImpl, store: false });
      const s = indexSummary(res, res.rows.map(x => ({ ...x, checked: "2026-12-10" })), res.sitemapPages);
      console.log(JSON.stringify({ res, calls, lines: indexCheckLines(s), total: sitemapEntries("2026-12-10").length }));`);
    const { res, calls, lines, total } = r;
    // Sitemap: Google's record read; last read 15 days ago, so a resubmission was tried and refused.
    expect(res.sitemap.lastDownloaded).toBe("2026-11-25T08:00:00Z");
    expect(res.sitemap.warnings).toBe(1);
    expect(res.sitemap.resubmitError).toContain("Full permission");
    expect(calls.filter(c => c.method === "PUT")).toHaveLength(1);
    // Pages: at most 60 a night, each a sitemap page, all with the property name.
    const inspected = calls.filter(c => c.url.includes("urlInspection")).map(c => JSON.parse(c.body));
    expect(inspected.length).toBe(60);
    expect(res.inspected).toBe(60);
    expect(inspected.every(b => b.siteUrl === "sc-domain:musicaltripplanner.com" && b.inspectionUrl.startsWith("https://musicaltripplanner.com/"))).toBe(true);
    // IndexNow: with nothing sent before, every sitemap page goes, with the key and its file.
    const ping = calls.find(c => c.url === "https://api.indexnow.org/indexnow");
    const pb = JSON.parse(ping.body);
    expect(pb.host).toBe("musicaltripplanner.com");
    expect(pb.key).toBe(KEY);
    expect(pb.keyLocation).toBe(`https://musicaltripplanner.com/${KEY}.txt`);
    expect(pb.urlList.length).toBe(total);
    expect(res.indexNow).toEqual({ sent: total, status: 200 });
    // Google's sign-in is never sent to IndexNow.
    expect(ping.auth).toBe("");
    // The email lines.
    expect(lines.join("\n")).toContain("On Google:");
    expect(lines.join("\n")).toContain("Sitemap: last read by Google 2026-11-25, 1 warning.");
    expect(lines.join("\n")).toContain("Sitemap NOT resubmitted: the site's Search Console account needs Full permission");
    expect(lines.join("\n")).toContain(`IndexNow (Bing and others): ${total} new or changed pages sent tonight.`);
  });

  test("chooses pages: never checked first, then oldest; IndexNow only new or changed pages", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { pickPages, pickIndexNow, onGoogle, indexSummary, indexCheckLines } from "./lib/index-check.js";
      const S = "https://musicaltripplanner.com";
      const pages = pickPages(["a", "b", "c", "d"], new Map([["a", "2026-12-09T01:00:00Z"], ["c", "2026-12-01T01:00:00Z"]]), 3);
      // A page that was not on Google at its last check goes before older pages that were (14 Dec 2026).
      const offFirst = pickPages(["a", "b", "c", "d"], new Map([["a", "2026-12-09T01:00:00Z"], ["c", "2026-12-01T01:00:00Z"], ["d", "2026-11-30T01:00:00Z"]]), 3, new Set(["a"]));
      const now = Date.parse("2026-12-10T01:40:00Z");
      const entries = [
        { loc: "/london/wicked/", cf: "weekly", lastmod: "2026-12-04" },   // sent 6 Dec, unchanged: not sent
        { loc: "/london/hamilton/", cf: "weekly", lastmod: "2026-12-09" }, // changed after it was sent: sent
        { loc: "/london/new-show/", cf: "weekly", lastmod: "2026-12-09" }, // never sent: sent
        { loc: "/london/matinees/", cf: "daily", lastmod: "2026-12-10" },  // daily, sent 2 days ago: not sent
        { loc: "/new-york/matinees/", cf: "daily", lastmod: "2026-12-10" },// daily, sent 8 days ago: sent
        { loc: "/about/", cf: "monthly", lastmod: "" }                     // no date, sent before: not sent
      ];
      const sent = new Map([[S + "/london/wicked/", "2026-12-06T01:40:00Z"], [S + "/london/hamilton/", "2026-12-06T01:40:00Z"],
        [S + "/london/matinees/", "2026-12-08T01:40:00Z"], [S + "/new-york/matinees/", "2026-12-02T01:40:00Z"], [S + "/about/", "2026-12-01T01:40:00Z"]]);
      const off = { url: S + "/new-york/wanted/", coverage: "Discovered - currently not indexed", verdict: "NEUTRAL", checked: "2026-12-10" };
      const on = { url: S + "/london/wicked/", coverage: "Submitted and indexed", verdict: "PASS", checked: "2026-12-10" };
      console.log(JSON.stringify({ pages, offFirst, send: pickIndexNow(entries, sent, now), on: onGoogle(on), off: onGoogle(off),
        lines: indexCheckLines(indexSummary(null, [on, off], 150)), none: indexCheckLines(null) }));`);
    expect(r.pages).toEqual(["b", "d", "c"]);
    expect(r.offFirst).toEqual(["b", "a", "d"]);
    expect(r.send).toEqual(["https://musicaltripplanner.com/london/hamilton/", "https://musicaltripplanner.com/london/new-show/", "https://musicaltripplanner.com/new-york/matinees/"]);
    expect(r.on).toBe(true);
    expect(r.off).toBe(false);
    expect(r.lines).toContain("On Google: 1 of the 2 sitemap pages checked so far (the sitemap has 150; up to 60 are checked a night).");
    expect(r.lines).toContain("NOT on Google: /new-york/wanted/ (Discovered - currently not indexed, checked 2026-12-10)");
    expect(r.none[0]).toContain("didn't run");
  });

  test("the daily email has a Google and Bing section", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { emailBodies } from "./lib/daily-report.js";
      const base = { kind: "mtp-daily", date: "2026-12-10", site: {}, impact: {}, gsc: {}, linkCheck: null };
      const ic = { run: { sitemap: { path: "x", lastDownloaded: "2026-12-09T00:00:00Z" }, indexNow: { sent: 3 }, errors: [] }, total: 150, checked: 60, onGoogle: 58,
        notOnGoogle: [{ url: "https://musicaltripplanner.com/new-york/wanted/", coverage: "Crawled - currently not indexed", checked: "2026-12-10" }] };
      console.log(JSON.stringify({ with: emailBodies({ ...base, indexCheck: ic }).text, without: emailBodies(base).text }));`);
    expect(r.with).toContain("Google and Bing\n- On Google: 58 of the 60 sitemap pages checked so far");
    expect(r.with).toContain("- NOT on Google: /new-york/wanted/ (Crawled - currently not indexed, checked 2026-12-10)");
    expect(r.with).toContain("- IndexNow (Bing and others): 3 new or changed pages sent tonight.");
    // Older reports without the check keep their old shape.
    expect(r.without).not.toContain("Google and Bing");
  });

  test("the IndexNow key file is served", async ({ request }) => {
    const res = await apiGet(request, `/${KEY}.txt`);
    expect(res.status()).toBe(200);
    expect((await res.text()).trim()).toBe(KEY);
  });
});
