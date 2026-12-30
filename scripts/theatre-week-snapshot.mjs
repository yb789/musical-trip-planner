// Makes the fixed week behind /guides/broadway-vs-west-end/ ("one ordinary week, listed on one day"):
//   node scripts/theatre-week-snapshot.mjs 2027-01-25 2027-01-11 2027-01-18 2027-02-01 2027-02-22 2027-03-01
// The first Monday is the week the page counts; the others only check that it is an ordinary one.
// Reads the planner's own live schedule and writes lib/theatre-week-data.js and the CSV that the page
// offers for download. Running times and theatres come from the show guide on the day it runs. The
// page quotes these numbers, so never run it "to refresh": make a new edition, with a new date.
import fs from "node:fs";
import { guideEntryFor } from "../lib/site-pages.js";
import { weekCsv, FULL_WEEK } from "../lib/theatre-week.js";

const [main, ...checks] = process.argv.slice(2);
if (!/^\d{4}-\d{2}-\d{2}$/.test(main || "")) throw new Error("give the Monday of the week, e.g. 2027-01-25");
const plus = (iso, n) => new Date(Date.parse(iso + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const dayIndex = iso => (new Date(iso + "T12:00:00Z").getUTCDay() + 6) % 7; // Monday = 0

async function week(citySlug, start) {
  const city = citySlug === "london" ? "london" : "broadway";
  const r = await fetch(`https://musicaltripplanner.com/api/schedule?city=${city}&start=${start}&end=${plus(start, 6)}`);
  const j = await r.json();
  if (!r.ok || !j.schedule) throw new Error(`${citySlug} ${start}: ${j.error || r.status}`);
  const shows = new Map();
  for (const [date, list] of Object.entries(j.schedule)) for (const [name, time] of list) {
    const g = guideEntryFor(citySlug, name);
    // Musicals and plays in West End and Broadway theatres; no arena shows, Off-West End or Off-Broadway.
    if (!g || g.offBroadway || g.offWestEnd || !["musical", "play"].includes(g.kind)) continue;
    if (!shows.has(g.id)) shows.set(g.id, { id: g.id, title: g.title, venue: g.venue, kind: g.kind, runtime: g.runtime, perfs: [] });
    shows.get(g.id).perfs.push([dayIndex(date), time]);
  }
  const all = [...shows.values()].sort((a, b) => a.title.localeCompare(b.title));
  for (const s of all) s.perfs.sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]));
  return { shows: all.filter(s => s.perfs.length >= FULL_WEEK), leftOut: all.filter(s => s.perfs.length < FULL_WEEK).map(s => ({ title: s.title, listed: s.perfs.length })) };
}

const data = { week: main, read: new Date().toISOString().slice(0, 10), london: await week("london", main), "new-york": await week("new-york", main), checks: [] };
for (const start of checks) {
  const row = { week: start };
  for (const c of ["london", "new-york"]) {
    const { shows } = await week(c, start);
    const evening = d => shows.filter(s => s.perfs.some(([x, t]) => x === d && t >= "17:00")).length;
    row[c] = { shows: shows.length, monday: evening(0), sunday: evening(6) };
  }
  data.checks.push(row);
}
fs.writeFileSync(new URL("../lib/theatre-week-data.js", import.meta.url), `// Written by scripts/theatre-week-snapshot.mjs. Don't edit by hand: the page quotes these numbers.\nexport const THEATRE_WEEK = ${JSON.stringify(data, null, 1).replace(/\[\n\s+(\d),\n\s+("[\d:]+")\n\s+\]/g, "[$1, $2]")};\n`);
fs.writeFileSync(new URL(`../static/data/west-end-broadway-week-${main}.csv`, import.meta.url), weekCsv(data));
console.log("wrote", data.london.shows.length, "London and", data["new-york"].shows.length, "New York shows");
