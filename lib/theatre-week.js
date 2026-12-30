// "Broadway vs the West End" (30 Dec 2026, Yuval's "lets try"): a page of findings that travel and
// theatre writers can quote and link to. Every number is counted here from one fixed, dated week
// (lib/theatre-week-data.js), so a figure somebody quotes never changes under them. The live
// answers for a visitor's own dates stay on the running-times, matinee and weekday pages.
export const FULL_WEEK = 7; // a show with fewer listed performances is opening, closing or not fully on sale
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const CITY = { london: "West End", "new-york": "Broadway" };
const EVENING = "17:00"; // the planner's own line between a matinee and an evening show
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const mins = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const clock = m => `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, "0")} ${m % 1440 < 720 ? "am" : "pm"}`;
const dur = m => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
const pct = (n, of) => `${Math.round((n / of) * 100)}%`;
const list = a => a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`;
const longDate = iso => new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
export function runMinutes(runtime) {
  const m = String(runtime || "").match(/^(\d+)h(?: (\d+)m)?/);
  return m ? Number(m[1]) * 60 + Number(m[2] || 0) : 0;
}
// The evening start a show uses most that week (the earlier one on a tie).
function usualEvening(show) {
  const n = new Map();
  for (const [, t] of show.perfs) if (t >= EVENING) n.set(t, (n.get(t) || 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || "";
}

export function weekStats(data) {
  const out = {};
  for (const c of Object.keys(CITY)) {
    const shows = data[c].shows;
    const on = (day, evening) => shows.filter(s => s.perfs.some(([d, t]) => d === day && (t >= EVENING) === evening));
    const timed = shows.filter(s => runMinutes(s.runtime));
    const ends = timed.flatMap(s => s.perfs.filter(([, t]) => t >= EVENING).map(([day, t]) => ({ title: s.title, day, start: mins(t), end: mins(t) + runMinutes(s.runtime) }))).sort((a, b) => a.end - b.end);
    const byLength = [...timed].sort((a, b) => runMinutes(a.runtime) - runMinutes(b.runtime));
    const same = m => timed.filter(s => runMinutes(s.runtime) === m);
    out[c] = {
      total: shows.length, timed: timed.length,
      evenings: DAYS.map((_, d) => on(d, true).length), matinees: DAYS.map((_, d) => on(d, false).length),
      mondayEvening: on(0, true).map(s => s.title), sundayEvening: on(6, true).map(s => s.title),
      endings: ends.length, byTen: ends.filter(e => e.end <= 22 * 60).length,
      saturday: ends.filter(e => e.day === 5).length, saturdayByTen: ends.filter(e => e.day === 5 && e.end <= 22 * 60).length,
      median: ends[Math.floor((ends.length - 1) / 2)].end, first: ends[0], last: ends[ends.length - 1],
      lastTitles: [...new Set(ends.filter(e => e.end === ends[ends.length - 1].end).map(e => e.title))],
      shortest: same(runMinutes(byLength[0].runtime)), longest: same(runMinutes(byLength[byLength.length - 1].runtime)),
      noBreak: timed.filter(s => /\bno (interval|intermission)/.test(s.runtime)).map(s => s.title)
    };
  }
  const ny = new Map(data["new-york"].shows.map(s => [s.id, s]));
  out.both = data.london.shows.filter(s => ny.has(s.id) && runMinutes(s.runtime) && runMinutes(ny.get(s.id).runtime)).map(s => {
    const n = ny.get(s.id), a = usualEvening(s), b = usualEvening(n);
    return { id: s.id, title: s.title, london: { start: mins(a), end: mins(a) + runMinutes(s.runtime) }, "new-york": { start: mins(b), end: mins(b) + runMinutes(n.runtime) } };
  });
  return out;
}

export function weekCsv(data) {
  const q = v => /[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  const rows = [["City", "Show", "Theatre", "Type", "Published running time", "Day", "Starts", "Ends about"]];
  for (const c of Object.keys(CITY)) for (const s of data[c].shows) for (const [d, t] of s.perfs) {
    const m = runMinutes(s.runtime), end = mins(t) + m;
    rows.push([CITY[c], s.title, s.venue, s.kind, s.runtime, DAYS[d], t, m ? `${String(Math.floor(end / 60) % 24).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}` : ""]);
  }
  return "\ufeff" + rows.map(r => r.map(q).join(",")).join("\r\n") + "\r\n";
}

export const COMPARE_URL = "/guides/broadway-vs-west-end/";
// Checked by hand on 30 Dec 2026, for the week of THEATRE_WEEK only: redo it when the week changes.
// Their page prints Monday's times under Sunday's date, and Sunday's own times in the "Show Time" column.
const CROSS_CHECK = `on 30 December 2026 we compared the Broadway times with the <a href="https://www.broadway.org/performance-times?start=2027-01-24" target="_blank" rel="noopener">Broadway League's own list</a>. All 23 shows have the same times there on all seven days. The League lists three more shows that week, and none of them plays on Monday or Sunday evening.`;

export function compareGuide(data) {
  const s = weekStats(data), L = s.london, N = s["new-york"];
  const end = new Date(Date.parse(data.week + "T12:00:00Z") + 6 * 86400000).toISOString().slice(0, 10);
  const weekText = `${longDate(data.week).replace(/ \d{4}$/, "").replace(longDate(end).split(" ")[1], "").trim()} to ${longDate(end)}`;
  const csv = `/data/west-end-broadway-week-${data.week}.csv`;
  const earlier = s.both.filter(x => x["new-york"].end < x.london.end);
  const gap = [...new Set(earlier.map(x => x.london.end - x["new-york"].end))];
  const range = (c, k) => { const v = data.checks.map(w => w[c][k]); return Math.min(...v) === Math.max(...v) ? `${v[0]}` : `${Math.min(...v)} to ${Math.max(...v)}`; };
  const link = (c, x) => `<a href="/${c}/${esc(x.id)}/" translate="no">${esc(x.title)}</a>`;
  const names = a => list(a.map(t => `<i translate="no">${esc(t)}</i>`));
  const bar = (n, of, c) => `<span class="wk-bar" title="${CITY[c]}: ${n} of ${of} shows (${pct(n, of)})"><span class="wk-fill ${c}" style="width:${((n / of) * 100).toFixed(1)}%"></span></span><span class="wk-n"><b>${n}</b> of ${of}</span>`;
  const chart = `<style>
.wk-key{display:flex;gap:18px;flex-wrap:wrap;font-size:14px;margin:0 0 10px}.wk-key span::before{content:"";display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:6px;vertical-align:-1px;background:#1c6fae}.wk-key .new-york::before{background:#c2570c}
.wk-day{display:grid;grid-template-columns:92px 1fr;gap:2px 10px;align-items:center;padding:7px 0;border-top:1px solid var(--line);font-size:14px}.wk-day>b{grid-row:span 2}
.wk-row{display:grid;grid-template-columns:1fr 66px;gap:8px;align-items:center}.wk-bar{display:block;height:12px}.wk-fill{display:block;height:100%;border-radius:0 4px 4px 0;background:#1c6fae}.wk-fill.new-york{background:#c2570c}.wk-n{font-size:13px;color:var(--muted);white-space:nowrap}.wk-n b{color:var(--ink)}
.wk-cite{background:#fff;border:1px solid var(--line);border-radius:10px;padding:12px;font-size:15px;user-select:all;overflow-wrap:anywhere}
</style><figure class="card" id="evenings" style="margin:0 0 12px"><figcaption style="font-weight:700;margin-bottom:8px">Shows with an evening performance, by day of the week</figcaption>
<div class="wk-key"><span class="london">West End</span><span class="new-york">Broadway</span></div>
${DAYS.map((d, i) => `<div class="wk-day"><b>${d}</b><div class="wk-row">${bar(L.evenings[i], L.total, "london")}</div><div class="wk-row">${bar(N.evenings[i], N.total, "new-york")}</div></div>`).join("\n")}</figure>`;
  const matinees = `<div class="card" id="matinees"><table><thead><tr><th>Shows with a matinee</th><th>West End (${L.total})</th><th>Broadway (${N.total})</th></tr></thead><tbody>${DAYS.map((d, i) => `<tr><td>${d}</td><td>${L.matinees[i]}</td><td>${N.matinees[i]}</td></tr>`).join("")}</tbody></table></div>`;
  const pairs = `<div class="card"><table><thead><tr><th>Show</th><th>West End: starts, ends about</th><th>Broadway: starts, ends about</th></tr></thead><tbody>${s.both.map(x => `<tr><td>${link("london", x)}</td><td>${clock(x.london.start)}, ${clock(x.london.end)}</td><td>${clock(x["new-york"].start)}, ${clock(x["new-york"].end)}</td></tr>`).join("")}</tbody></table></div>`;
  const quiet = `On Sunday evening only ${L.evenings[6]} of ${L.total} West End shows play. On Monday evening only ${N.evenings[0]} of ${N.total} Broadway shows do.`;
  const title = "Broadway vs the West End: the quiet nights and the finish times";
  const cite = `Musical Trip Planner, "${title}", week of ${weekText}. https://musicaltripplanner.com${COMPARE_URL}`;
  return {
    slug: "broadway-vs-west-end", title,
    lead: `One ordinary theatre week in both cities, counted show by show: ${weekText}`,
    description: `${quiet} Which nights are quiet, when shows finish, and which midweek day has the matinees, counted for ${L.total + N.total} shows.`,
    updated: data.read,
    intro: `London and New York go quiet on different nights. <b>${quiet}</b> My wife and I built a free planner for theatre trips to both cities. From its listings we counted one ordinary week, ${weekText}, for ${L.total} West End and ${N.total} Broadway musicals and plays.`,
    sections: [
      { h: "The findings in short", html: `<div class="card"><ul style="margin:0;padding-left:20px">
<li><b>London's quiet night is Sunday.</b> ${L.evenings[6]} of ${L.total} West End shows (${pct(L.evenings[6], L.total)}) have a Sunday evening performance. On Broadway it is ${N.evenings[6]} of ${N.total} (${pct(N.evenings[6], N.total)}).</li>
<li><b>New York's quiet night is Monday.</b> ${N.evenings[0]} of ${N.total} Broadway shows (${pct(N.evenings[0], N.total)}) play on Monday evening. In the West End it is ${L.evenings[0]} of ${L.total} (${pct(L.evenings[0], L.total)}).</li>
<li><b>Broadway lets you out earlier.</b> ${pct(N.byTen, N.endings)} of its evening performances end by about 10 pm, against ${pct(L.byTen, L.endings)} in the West End.</li>
<li><b>Wednesday is New York's midweek matinee day.</b> ${N.matinees[2]} Broadway shows have a Wednesday matinee and ${N.matinees[3]} a Thursday one. London splits them: ${L.matinees[2]} on Wednesday, ${L.matinees[3]} on Thursday.</li>
</ul></div>` },
      { h: "Which nights are quiet?", html: `${chart}
<p>In the West End the Sunday evening shows are ${names(L.sundayEvening)}. On Broadway the Monday evening shows are ${names(N.mondayEvening)}.</p>
<p><b>For a trip:</b> landing in London on a Sunday, look for a matinee instead: ${L.matinees[6]} West End shows have one that day. In New York keep Monday for something else, or book one of the few shows that play. See the shows for the coming weeks on <a href="/london/sunday/">Sundays in London</a> and <a href="/new-york/monday/">Mondays in New York</a>.</p>` },
      { h: "When do the shows finish?", html: `<p>The middle evening performance ends about <b>${clock(N.median)}</b> on Broadway and about <b>${clock(L.median)}</b> in the West End. The difference is mostly the start time, not the length. Of the ${s.both.length} shows that play in both cities, ${earlier.length} usually finish earlier in New York${gap.length === 1 ? `, each by ${gap[0]} minutes` : ""}.</p>${pairs}
<p>Saturday is New York's late night: only ${pct(N.saturdayByTen, N.saturday)} of Broadway's Saturday evening performances end by about 10 pm, against ${pct(N.byTen, N.endings)} over the whole week. The latest finish of the week is about ${clock(N.last.end)} on Broadway (${names(N.lastTitles)}) and about ${clock(L.last.end)} in the West End (${names(L.lastTitles)}).</p>` },
      { h: "The shortest and the longest", html: `<ul>
<li><b>West End:</b> the shortest is ${L.shortest.map(x => link("london", x)).join(" and ")} (${dur(runMinutes(L.shortest[0].runtime))}), the longest ${L.longest.map(x => link("london", x)).join(" and ")} (${dur(runMinutes(L.longest[0].runtime))}). ${L.noBreak.length} of ${L.timed} shows have no interval: ${names(L.noBreak)}.</li>
<li><b>Broadway:</b> the shortest is ${N.shortest.map(x => link("new-york", x)).join(" and ")} (${dur(runMinutes(N.shortest[0].runtime))}), the longest ${N.longest.map(x => link("new-york", x)).join(" and ")} (${dur(runMinutes(N.longest[0].runtime))}). ${N.noBreak.length} of the ${N.timed} shows with a published running time have no intermission: ${names(N.noBreak)}.</li></ul>
<p>Every show's length is on the <a href="/london/running-times/">West End</a> and <a href="/new-york/running-times/">Broadway</a> running-time pages.</p>` },
      { h: "Which days have matinees?", html: `${matinees}<p>Two shows in one day? See <a href="/guides/two-shows-one-day/">how to fit them in</a>.</p>` },
      { h: "How we counted", html: `<ul>
<li><b>The week:</b> ${weekText}, with no public holiday in either city. We read the listings on ${longDate(data.read)}. Shows can add, move or cancel performances after that.</li>
<li><b>The shows:</b> musicals and plays in West End and Broadway theatres that our planner lists. It is not every show in either city. Off-West End, Off-Broadway, concerts and arena shows are not counted.</li>
<li><b>Left out:</b> shows with fewer than ${FULL_WEEK} listed performances that week, because they are opening, closing, or have few dates on sale: ${list([...data.london.leftOut.map(x => `<i translate="no">${esc(x.title)}</i> (West End)`), ...data["new-york"].leftOut.map(x => `<i translate="no">${esc(x.title)}</i> (Broadway)`)])}.</li>
<li><b>Evening</b> means a start at 5 pm or later. <b>Finish time</b> is the start plus the published running time, so the real end can be a few minutes later. ${N.total - N.timed ? `${N.total - N.timed} Broadway shows had no published running time and are left out of the finish times. ` : ""}</li>
<li><b>Is it a typical week?</b> We counted ${data.checks.length} more weeks between January and early March 2027 the same way. London has ${range("london", "sunday")} shows on Sunday evenings, and Broadway has ${range("new-york", "monday")} on Monday evenings. Broadway's Sunday evenings move more, from ${range("new-york", "sunday")} shows; the busiest is the Sunday before Martin Luther King Day.</li>
<li><b>A second source:</b> ${CROSS_CHECK}</li></ul>` },
      { h: "Use these numbers", html: `<p>Writing about a theatre trip? You are welcome to quote any of this. Please link to this page as the source. The figures here stay as they are; a new count will get its own date.</p><p class="wk-cite">${esc(cite)}</p><p><a class="btn" href="${csv}" download>Download every performance we counted (CSV)</a></p><p>Need another cut of the data, or found a mistake? <a href="/about/">Write to us</a>.</p>` }
    ],
    faq: [
      { q: "Are there West End shows on Sunday evening?", a: `A few. In the week of ${weekText}, ${L.evenings[6]} of ${L.total} West End shows have a Sunday evening performance: ${list(L.sundayEvening)}. ${L.matinees[6]} have a Sunday matinee.` },
      { q: "Are Broadway shows dark on Mondays?", a: `Most are. In the week of ${weekText}, ${N.evenings[0]} of ${N.total} Broadway shows play on Monday evening: ${list(N.mondayEvening)}.` },
      { q: "Do Broadway shows end earlier than West End shows?", a: `Usually, because many start at 7 pm instead of 7:30 pm. The middle evening performance ends about ${clock(N.median)} on Broadway and about ${clock(L.median)} in the West End.` }
    ],
    cta: { href: "/#/plan", label: "See what plays on your dates" },
    dataset: { name: `West End and Broadway performances, ${weekText}`, description: `Day, start time and approximate finish time of every performance of ${L.total} West End and ${N.total} Broadway shows in one week.`, csv, temporal: `${data.week}/${end}` }
  };
}
