// The guide check runs twice a week (10 Dec 2026, Yuval's wish): Mondays and Thursdays.
// Show-Data Keeper reads its email at 07:31 Israel time on both days and searches Gmail for the
// subject "Guide check", so the cron times and that subject must stay as they are.
// Vercel rules for cron expressions: five fields, numbers only (no MON/THU), at most once a day on
// the Hobby plan, and times are UTC.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");

test.describe("guide check schedule", () => {
  test("runs on Mondays and Thursdays, early enough for Show-Data Keeper", () => {
    const crons = JSON.parse(read("vercel.json")).crons.filter(c => c.path === "/api/guide-check");
    const days = [];
    for (const { schedule } of crons) {
      const f = schedule.trim().split(/\s+/);
      expect(f, schedule).toHaveLength(5);
      const [min, hour, dom, month, dow] = f;
      expect(min, schedule).toMatch(/^\d+$/);   // once a day: fixed minute and hour
      expect(hour, schedule).toMatch(/^\d+$/);
      expect([dom, month], schedule).toEqual(["*", "*"]);
      expect(dow, schedule).toMatch(/^[0-6]$/);
      // 07:31 Israel time is 05:31 UTC in winter and 04:31 in summer; Hobby may run up to 59
      // minutes late, so the run must be set for 03:xx UTC or earlier.
      expect(Number(hour), schedule).toBeLessThanOrEqual(3);
      days.push(Number(dow));
    }
    expect(days.sort()).toEqual([1, 4]);
  });

  test("the email subject still starts with \"Guide check\"", () => {
    expect(read("lib/guide-check.js")).toContain("subject: `Guide check ${");
  });
});
