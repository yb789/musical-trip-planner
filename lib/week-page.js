// "This week" timetable (1 Jan 2027, Yuval's "do it", and "will you be able to book straight from this
// weekly view?"): every show of the week in one grid, a row per show and a column per day, and a tap on
// a time opens the ticket buttons for exactly that performance. The same week can be saved as a picture
// (api/og.js ?week=), which carries this page's address and the planner's.
//   /london/this-week/  /new-york/this-week/        the next seven days
//   …/this-week/?week=YYYY-MM-DD                    one of the next eight Mondays' weeks
import { CITIES, SITE, AREA, WEEK_SLUG, WEEKEND_SLUG, guide, key, kindOf, KINDS, matchListing, cleanListingName, ignoredListingKeys, otherVenue, GENERIC_VENUE, cityClock, firstDate, isPastBooking,
  showPerformances, NOT_BOOKABLE, runtimeMinutes, addMin, clock, longDate, weekday, holidayLabel, plannerLink, goPath, sellerOf, ltdPage, LTD_NAME, seatPlanFor, layout, breadcrumbLd, esc, addIso } from "./site-pages.js";
import { seatPlanPerformanceUrl } from "./seatplan.js";

const TIME = /^\d{2}:\d{2}$/;
const evening = t => t >= "17:00";
const bare = s => s.replace(/^(the|a|an)\s+/i, "").toLowerCase();
const shortDate = iso => new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export const weekRange = (a, b) => a.slice(0, 7) === b.slice(0, 7) ? `${Number(a.slice(8))}–${shortDate(b)}` : `${shortDate(a)} – ${shortDate(b)}`;
// The time as printed in a cell: 24-hour for London, 12-hour for New York. Colour says matinee or evening.
export const cellTime = (citySlug, t) => citySlug === "london" ? t : `${Number(t.slice(0, 2)) % 12 || 12}:${t.slice(3)}`;

// Performances Ticketmaster sells that the planner's schedule leaves out. On 1 Jan 2027 Hamlet Hail to
// the Thief was sold out at London Box Office on Fri 8 and Sat 9 Jan, so the schedule had nothing, while
// Ticketmaster still sold both evenings. Uses the same one-answer-per-show-and-month lookups as
// /api/tm-link, up to a day old, so the page adds few lookups to the daily allowance. What isn't
// answered within `budgetMs` is left for the next time (complete: false, and the page is kept briefly).
export async function ticketmasterExtras(citySlug, dates, { budgetMs = 5000, lookup = showPerformances } = {}) {
  const first = dates[0], last = dates[dates.length - 1], out = [];
  const months = [...new Set([first.slice(0, 7), last.slice(0, 7)])];
  const jobs = guide(citySlug).filter(g => !g.closed && !isPastBooking(g) && !(g.status === "upcoming" && (firstDate(g) || "9999") > last))
    .flatMap(g => months.map(m => ({ g, m })));
  const until = Date.now() + budgetMs;
  let complete = true;
  const lane = async () => {
    while (jobs.length) {
      if (Date.now() > until) { complete = false; return; }
      const { g, m } = jobs.shift();
      let r;
      try { r = await lookup(citySlug, g, { start: addIso(m + "-01", -1), days: 33, maxAge: 24 * 3600 * 1000 }); } catch { r = { ok: false }; }
      if (!r.ok && r.reason !== "no-key") complete = false;
      for (const p of r.performances || []) {
        if (p.date < first || p.date > last || !TIME.test(p.time) || !p.url || NOT_BOOKABLE.has(String(p.status).toLowerCase())) continue;
        out.push({ id: g.id, date: p.date, time: p.time });
      }
    }
  };
  let timer;
  await Promise.race([Promise.all([lane(), lane(), lane()]), new Promise(ok => { timer = setTimeout(() => { complete = false; ok(); }, budgetMs + 500); })]);
  clearTimeout(timer);
  return { performances: [...out], complete };
}

// The week as rows: { dates, shows: [{ id, g, title, venue, kind, days: { date: [{ time, until, sold, alt }] } }] }.
// Days and performances that are over (by the city's clock) are left out.
export function weekModel(citySlug, data, { now = new Date(), extras = [] } = {}) {
  const here = cityClock(citySlug, new Date(now).getTime());
  const dates = data?.start && data?.end ? Array.from({ length: 7 }, (_, i) => addIso(data.start, i)).filter(d => d <= data.end && d >= here.date) : [];
  const ignored = ignoredListingKeys(citySlug);
  const info = new Map((data?.shows || []).map(s => [s.name, s]));
  const shows = new Map();
  const rowFor = (g, name) => {
    const id = g ? g.id : key(name);
    if (!shows.has(id)) {
      const v = info.get(name)?.venue || "";
      shows.set(id, { id, g, name, title: g?.title || cleanListingName(name) || name, venue: g?.venue || (GENERIC_VENUE.test(v) ? "" : v), kind: g ? kindOf(g) : KINDS[info.get(name)?.kind] ? info.get(name).kind : "musical", days: {} });
    }
    return shows.get(id);
  };
  for (const date of dates) {
    for (const [name, time, meta = {}] of data.schedule?.[date] || []) {
      if (!TIME.test(time)) continue;
      const g = matchListing(citySlug, name);
      if (!g && (ignored.has(key(name)) || ignored.has(key(cleanListingName(name))))) continue;
      if (g && otherVenue(g, [info.get(name)?.venue || ""])) continue;
      const list = rowFor(g, name).days[date] ||= [];
      if (!list.some(p => p.time === time)) list.push({ time, sold: !!meta.soldOut, alt: meta.url || info.get(name)?.sourceTicketUrl || "" });
    }
  }
  // Only for an afternoon or evening the schedule has nothing on: two sources may print 19:30 and 19:45.
  const had = new Set([...shows.values()].flatMap(s => Object.entries(s.days).flatMap(([d, l]) => l.map(p => `${s.id}|${d}|${evening(p.time)}`))));
  for (const p of extras) {
    const g = guide(citySlug).find(x => x.id === p.id);
    if (!g || !dates.includes(p.date) || had.has(`${p.id}|${p.date}|${evening(p.time)}`)) continue;
    const list = rowFor(g, g.title).days[p.date] ||= [];
    if (!list.some(x => x.time === p.time)) list.push({ time: p.time, sold: false, alt: "" });
  }
  for (const s of shows.values()) for (const d of Object.keys(s.days)) {
    const left = s.days[d].filter(p => d > here.date || p.time > here.time).sort((a, b) => a.time.localeCompare(b.time));
    // Timed entry (a start every 15 minutes): one cell per session, from its first time on.
    s.days[d] = [left.filter(p => !evening(p.time)), left.filter(p => evening(p.time))].flatMap(l => l.length <= 3 ? l : [{ ...l[0], until: l[l.length - 1].time, sold: l.every(p => p.sold) }]);
    if (!s.days[d].length) delete s.days[d];
  }
  const list = [...shows.values()].filter(s => Object.keys(s.days).length).sort((a, b) => bare(a.title).localeCompare(bare(b.title)));
  return { citySlug, dates, shows: list, musicals: list.filter(s => s.kind === "musical"), others: list.filter(s => s.kind !== "musical"), refreshedAt: data?.refreshedAt || "" };
}
const onDay = (shows, d) => shows.filter(s => s.days[d]).length;
const dayName = (iso, len = 3) => weekday(iso).slice(0, len);

const CSS = `<style>
.wkkey{display:flex;flex-wrap:wrap;gap:8px 18px;align-items:center;font-size:14px;margin:12px 0}
.wt{display:flex;align-items:center;justify-content:center;min-height:44px;padding:2px;border-radius:8px;background:#3b2350;color:#fff;font-size:14px;font-weight:700;text-decoration:none;text-align:center;line-height:1.15}
.wt.m{background:#ffc93c;color:#2a1216}.wt.so{background:#e7e1d6;color:#6b665f;text-decoration:line-through}.wt:hover{filter:brightness(1.1)}.wt:focus-visible{outline:3px solid var(--green);outline-offset:2px}
.wkkey .wt{display:inline-flex;min-height:28px;padding:2px 9px;margin-right:6px}
.wgrid{background:var(--paper);border:1px solid var(--line);border-radius:16px;padding:0 10px 6px;margin:0 0 14px}
.wrow{display:grid;grid-template-columns:190px repeat(7,minmax(0,1fr));gap:4px;padding:6px 0;border-bottom:1px solid var(--line);align-items:center}.wrow:last-child{border-bottom:0}
.whead{position:sticky;top:0;z-index:5;background:var(--paper);border-radius:16px 16px 0 0;border-bottom:2px solid var(--gold)}
.wday{text-align:center;font-size:12px;line-height:1.3;color:var(--muted)}.wday b{display:block;font-size:14px;color:var(--ink)}
.wname{font-size:15px;line-height:1.25;padding-right:6px}.wname a{font-weight:700;color:var(--ink);text-decoration:none}.wname small{display:block;color:var(--muted);font-size:12px}
.wcell{display:flex;flex-direction:column;gap:4px;min-width:0}
#wkBuy{border:0;border-radius:18px;padding:20px;width:min(440px,calc(100vw - 24px));max-height:calc(100dvh - 24px);overflow:auto;background:var(--paper);color:var(--ink)}#wkBuy::backdrop{background:rgba(23,19,15,.6)}
#wkBuy h2{margin:0 44px 4px 0}#wkBuy .x{position:absolute;right:12px;top:12px;width:44px;height:44px;border:1px solid var(--line);border-radius:12px;background:#fffaf2;font-size:20px;cursor:pointer;color:var(--ink)}
#wkBuy .buy{display:grid;gap:8px;margin:14px 0}#wkBuy .btn{width:100%}#wkBuy [hidden]{display:none}#wkBuy p{margin:4px 0}#wkBuy .more{display:flex;flex-wrap:wrap;gap:6px 18px;font-size:15px}
.wviews{display:flex;flex-wrap:wrap;gap:6px;margin:16px 0 12px}.wviews button{min-height:44px;padding:6px 13px;border:1px solid var(--line);border-radius:12px;background:var(--paper);color:var(--ink);font:600 14px/1.2 inherit;font-family:inherit;cursor:pointer}.wviews button[aria-pressed="true"]{background:var(--green);border-color:var(--green);color:#fff}
.wt small{display:none}
@media(max-width:700px){.wrow{grid-template-columns:repeat(7,minmax(0,1fr));gap:4px 3px}.wname{grid-column:1/-1}.wname small{display:inline;margin-left:6px}.whead .wname{display:none}.wgrid{padding:0 6px 6px}.wt{font-size:13px}.wviews{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}.wviews button{padding:6px 2px}}
.wgrid.day .whead{display:none}.wgrid.day .wrow{grid-template-columns:minmax(0,1fr) minmax(0,auto)}.wgrid.day .wrow[hidden],.wgrid.day .wrow>[hidden]{display:none}.wgrid.day .wname{grid-column:auto}.wgrid.day .wname small{display:block;margin:0}.wgrid.day .wcell{flex-direction:row;flex-wrap:wrap;justify-content:flex-end;gap:6px}.wgrid.day .wt{flex-direction:column;min-width:84px;min-height:50px;font-size:17px}.wgrid.day .wt small{display:block;font-size:11px;font-weight:400}
.ny .wt{background:#14226b}.ny .wt.m{background:#ffc93c;color:#0e1f5b}.ny .wt.so{background:#dde5f1;color:#55617a}.ny #wkBuy .x{background:#f6faff}.ny #wkBuy::backdrop{background:rgba(10,18,54,.6)}
@media print{.whead{position:static}}
</style>`;

// Opens the ticket buttons of the time that was tapped. Without this script (or without <dialog>) a time
// is a plain link to the show's page, which has the buttons too. Ticketmaster is asked only for the
// performance a visitor opens; the official site is offered only when no other seller has the show.
const script = (city, official) => `<script>(function(){var d=document.getElementById('wkBuy');if(!d||!d.showModal)return;var $=function(s){return d.querySelector(s)},turn=0;
document.addEventListener('click',function(e){var a=e.target.closest?e.target.closest('a.wt[data-w]'):null;if(!a||e.metaKey||e.ctrlKey||e.shiftKey)return;e.preventDefault();
var r=a.closest('.wrow'),my=++turn,n=r.querySelector('.wname a,.wname b').textContent;d.dataset.show=n;$('h2').textContent=n;$('.when').textContent=a.dataset.w;$('.where').textContent=r.dataset.venue||'';
$('.sold').hidden=!a.classList.contains('so');
var set=function(k,u){var b=$('.'+k);b.hidden=!u;if(u)b.href=u;else b.removeAttribute('href')};
set('ltd',r.dataset.lt);set('sp',a.dataset.sp);set('tm','');set('alt','');$('.ltdnote').hidden=!r.dataset.lt;$('.none').hidden=true;
var page=r.dataset.page;$('.page').hidden=!page;if(page)$('.page').href=page;$('.plan').href=r.dataset.plan;
var done=function(){if(my!==turn)return;$('.wait').hidden=true;if(!r.dataset.lt&&!a.dataset.sp&&$('.tm').hidden){if(a.dataset.alt)set('alt',a.dataset.alt);else $('.none').hidden=false}};
var ask=function(again){fetch('/api/tm-link?city=${city}&src=week&date='+a.dataset.d+'&time='+encodeURIComponent(a.dataset.t)+'&name='+encodeURIComponent(r.dataset.tm)).then(function(x){return x.ok?x.json():{}}).then(function(j){if(my!==turn)return;if(j.url)set('tm',j.url);else if(j.retry&&!again)return setTimeout(function(){if(my===turn)ask(true)},2500);done()}).catch(done)};
if(r.dataset.tm){$('.wait').hidden=false;ask(false)}else done();
d.showModal()});
$('.x').addEventListener('click',function(){d.close()});d.addEventListener('click',function(e){if(e.target===d)d.close()});d.addEventListener('close',function(){turn++})})();</script>`;

// "One day" view (Yuval, 1 Jan 2027: "maybe we can have a daily view and a weekly view"): the same rows,
// only the shows on that day, earliest first, with finish times. #sat-9 in the address opens that day.
const viewScript = `<script>(function(){var v=document.querySelector('.wviews');if(!v)return;v.hidden=false;var grids=[].slice.call(document.querySelectorAll('.wgrid')).map(function(g){var h=document.getElementById(g.dataset.for);return{g:g,h:h,t:h.textContent,rows:[].slice.call(g.querySelectorAll('.wrow:not(.whead)'))}});
function show(b,push){var i=b.dataset.i===''?-1:+b.dataset.i;[].forEach.call(v.querySelectorAll('button'),function(x){x.setAttribute('aria-pressed',x===b)});
grids.forEach(function(o){o.g.classList.toggle('day',i>=0);var on=0;var key=function(r){var t=r.children[i+1].querySelector('.wt');return t?t.dataset.t:''};
o.rows.forEach(function(r){[].forEach.call(r.children,function(c,n){c.hidden=i>=0&&n>0&&n!==i+1});r.hidden=i>=0&&!key(r);if(!r.hidden)on++});
(i<0?o.rows:o.rows.slice().sort(function(a,b){return key(a)<key(b)?-1:key(a)>key(b)?1:o.rows.indexOf(a)-o.rows.indexOf(b)})).forEach(function(r){o.g.appendChild(r)});
o.h.textContent=i<0?o.t:o.t.replace(/: .*/,'')+' on '+b.dataset.name+': '+on;o.g.hidden=i>=0&&!on});
if(push)try{history.replaceState(history.state,'',location.pathname+location.search+(i<0?'':'#'+b.dataset.day))}catch(e){}}
v.addEventListener('click',function(e){var b=e.target.closest('button');if(b)show(b,true)});
var want=location.hash.slice(1),first=want&&/^[a-z]{3}-[0-9]{1,2}$/.test(want)&&v.querySelector('[data-day="'+want+'"]');if(first)show(first,false)})();</script>`;

// opts: now, spShows (SeatPlan's list), extras (ticketmasterExtras().performances), week ("" or a Monday), weeks.
export function renderWeek(citySlug, data, opts = {}) {
  const c = CITIES[citySlug];
  if (!c) return null;
  const now = opts.now || new Date(), area = AREA[citySlug], week = opts.week || "";
  const m = weekModel(citySlug, data, { now, extras: opts.extras });
  const { dates, shows } = m, any = shows.length > 0;
  const canonical = `/${citySlug}/${WEEK_SLUG}/`;
  const range = dates.length ? weekRange(dates[0], dates[dates.length - 1]) : "";
  const count = shows.reduce((n, s) => n + Object.values(s.days).flat().length, 0);
  const picker = (opts.weeks || []).length ? `<nav class="weeks" aria-label="Choose a week"><a href="${canonical}"${week ? "" : ' aria-current="page"'}>Next 7 days</a>${opts.weeks.map(w => {
    const h = holidayLabel(citySlug, w);
    return `<a href="${canonical}?week=${w}"${w === week ? ' aria-current="page"' : ""}>${esc(weekRange(w, addIso(w, 6)))}${h ? `<small>${esc(h)}</small>` : ""}</a>`;
  }).join("")}</nav>` : "";
  const spCache = new Map();
  const cell = (s, d) => {
    if (!s.days[d]) return `<div class="wcell"></div>`;
    if (!spCache.has(s.id)) spCache.set(s.id, seatPlanFor(citySlug, s.g, s.name, opts.spShows));
    const sub = `week-${s.g ? s.g.id : "show"}`, mins = s.g && s.g.parts !== 2 ? runtimeMinutes(s.g.runtime) : 0;
    return `<div class="wcell">${s.days[d].map(p => {
      const sp = spCache.get(s.id) ? goPath(seatPlanPerformanceUrl(spCache.get(s.id), d, p.until ? "" : p.time), sub) : "";
      const alt = p.alt && sellerOf(p.alt) ? goPath(p.alt, sub) : "";
      const when = `${weekday(d)} ${longDate(d)}, ${clock(p.time)}${p.until ? ` to ${clock(p.until)} (timed entry)` : mins ? `, ends about ${clock(addMin(p.time, mins))}` : ""}`;
      return `<a class="wt${evening(p.time) ? "" : " m"}${p.sold ? " so" : ""}" href="${s.g ? `/${citySlug}/${esc(s.g.id)}/` : "#"}" rel="nofollow" data-w="${esc(when)}" data-d="${d}" data-t="${p.time}"${sp ? ` data-sp="${esc(sp)}"` : ""}${alt ? ` data-alt="${esc(alt)}"` : ""} aria-label="${esc(`${s.title}, ${when}${p.sold ? ", listed as sold out" : ""}: tickets`)}">${esc(cellTime(citySlug, p.time))}${p.until ? "+" : ""}${mins && !p.until ? `<small>ends ${esc(cellTime(citySlug, addMin(p.time, mins)))}</small>` : ""}</a>`;
    }).join("")}</div>`;
  };
  const row = s => {
    const lt = s.g ? ltdPage(citySlug, s.g) : "", tags = [s.kind !== "musical" && s.kind !== "play" ? KINDS[s.kind].label : "", s.g?.offBroadway ? "Off-Broadway" : "", s.g?.offWestEnd ? "Off-West End" : ""].filter(Boolean);
    return `<div class="wrow" data-venue="${esc(s.venue)}" data-plan="${esc(plannerLink(citySlug, s.g))}"${s.g ? ` data-tm="${esc(s.g.title)}" data-page="/${citySlug}/${esc(s.g.id)}/"` : ""}${lt ? ` data-lt="${esc(goPath(lt, `week-${s.g.id}`))}"` : ""}><div class="wname" translate="no">${s.g ? `<a href="/${citySlug}/${esc(s.g.id)}/">${esc(s.title)}</a>` : `<b>${esc(s.title)}</b>`}<small>${esc([s.venue, ...tags].filter(Boolean).join(" · "))}</small></div>${dates.map(d => cell(s, d)).join("")}${"<div></div>".repeat(7 - dates.length)}</div>`;
  };
  const table = (id, title, list) => list.length ? `<h2 id="${id}">${esc(title)}: ${list.length}</h2><div class="wgrid" data-for="${id}"><div class="wrow whead"><div class="wname"></div>${dates.map(d => `<div class="wday"><b>${dayName(d)} ${Number(d.slice(8))}</b>${onDay(list, d)} on</div>`).join("")}${"<div></div>".repeat(7 - dates.length)}</div>${list.map(row).join("\n")}</div>` : "";
  const pic = kind => `/api/og?week=${citySlug}&kind=${kind}&start=${data.start}`;
  const perDay = dates.map(d => `${weekday(d)} ${Number(d.slice(8))}: ${onDay(shows, d)}`).join(", ");
  const quiet = dates.filter(d => onDay(shows, d)).sort((a, b) => onDay(shows, a) - onDay(shows, b))[0];
  const when = week ? `in the week of ${range}` : "this week";
  const faq = !any ? [] : [
    [`How many ${area} shows are on ${when}?`, `${shows.length} shows with ${count} performances are listed for ${range}: ${m.musicals.length} musicals and ${m.others.length} plays and other shows. Shows playing each day: ${perDay}.`],
    [`Which ${area} shows play on ${weekday(quiet)}?`, `${weekday(quiet)} ${longDate(quiet)} is the quietest day, with ${onDay(shows, quiet)} shows listed: ${shows.filter(s => s.days[quiet]).slice(0, 25).map(s => s.title).join(", ")}${onDay(shows, quiet) > 25 ? " and more" : ""}.`]
  ];
  const updated = m.refreshedAt ? new Date(m.refreshedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "";
  const official = citySlug === "london" ? "London Box Office" : "Broadway.com";
  const buy = (k, text) => `<a class="btn ${k}" target="_blank" rel="noopener nofollow sponsored" translate="no" hidden>${text}</a>`;
  const body = `${CSS}
<p>Every ${esc(area)} show and its times in one table. <b>Tap a time to get tickets for that performance.</b></p>
<div class="cta"><a class="btn primary" href="#${m.musicals.length ? "musicals" : "plays"}">Pick from this week</a><a class="btn primary" href="${esc(plannerLink(citySlug))}">Plan my own dates</a></div>
${picker}
${any ? `<div class="wviews" role="group" aria-label="Whole week or one day" hidden><button type="button" data-i="" aria-pressed="true">Whole week</button>${dates.map((d, i) => `<button type="button" data-i="${i}" data-day="${dayName(d).toLowerCase()}-${Number(d.slice(8))}" data-name="${weekday(d)} ${Number(d.slice(8))}" aria-pressed="false">${dayName(d)} ${Number(d.slice(8))}</button>`).join("")}</div>
<div class="wkkey"><span><span class="wt m">${citySlug === "london" ? "14:30" : "2:00"}</span>matinee</span><span><span class="wt">${citySlug === "london" ? "19:30" : "8:00"}</span>evening</span>${m.musicals.length && m.others.length ? `<a href="#plays">Jump to plays &amp; more</a>` : ""}</div>
${table("musicals", "Musicals", m.musicals)}
${table("plays", "Plays & more", m.others)}
<div class="card"><b>Keep this week or send it to a friend.</b> Save it as a picture:${m.musicals.length ? ` <a href="${esc(pic("musicals"))}" target="_blank" rel="nofollow noopener">musicals</a>` : ""}${m.musicals.length && m.others.length ? " ·" : ""}${m.others.length ? ` <a href="${esc(pic("plays"))}" target="_blank" rel="nofollow noopener">plays &amp; more</a>` : ""}</div>
<div class="cta"><a class="btn" href="/${citySlug}/${WEEKEND_SLUG}/">This weekend</a><a class="btn" href="/${citySlug}/matinees/">Matinees by day</a></div>
<h2>Quick answers</h2><div class="card faq">${faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join("")}</div>`
    : `<div class="card"><p>This week's times aren't available right now. Please try again later, or <a href="${esc(plannerLink(citySlug))}">open the planner</a>.</p></div>`}
<p class="note">${updated ? `Times last checked ${esc(updated)}. ` : ""}They come from public listings and can change; a sold-out performance may be missing. Always confirm with the theatre or ticket seller before booking. Ticket links go to third-party sellers, and some may be affiliate links that earn us a small commission at no extra cost to you. Musical Trip Planner is a free planning tool, not a ticket seller.</p>
<dialog id="wkBuy" aria-labelledby="wkBuyT"><button type="button" class="x" aria-label="Close">✕</button><h2 id="wkBuyT" translate="no"></h2><p class="when"></p><p class="where muted" translate="no"></p>
<p class="sold" hidden>This one was listed as sold out. Other sellers may still have seats.</p>
<div class="buy">${citySlug === "london" ? buy("ltd", LTD_NAME) : `<a class="ltd" hidden></a>`}${buy("sp", "SeatPlan")}${buy("tix tm", "Ticketmaster")}${buy("alt", official)}</div>
<p class="wait muted" role="status" hidden>Checking Ticketmaster…</p><p class="none" hidden>We have no ticket link for this one yet. Try the theatre's own site.</p>
<p class="ltdnote muted" hidden>${LTD_NAME} opens the show's page: choose the date there.</p>
<p class="more"><a class="page">About this show</a><a class="plan">Plan a trip around it</a></p></dialog>
${any ? viewScript : ""}
${script(c.data, official)}`;
  const crumb = "This week";
  const jsonld = [breadcrumbLd([{ name: "Planner", href: "/" }, { name: c.hub, href: `/${citySlug}/` }, { name: crumb, href: canonical }])];
  if (faq.length) jsonld.push({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) });
  return layout({
    title: `${area} Shows ${week ? "Week of" : "This Week"} ${range ? (week ? range : `(${range})`) : ""}: Timetable & Tickets`.replace(/\s+:/, ":"),
    description: any ? `${shows.length} ${area} shows, ${count} performances, ${range}: every matinee and evening time in one table. Tap a time to get tickets.` : `Every ${area} show this week in one table, with matinee and evening times and ticket links.`,
    canonical, noindex: !any, h1: `${area} shows ${when}`, lead: any ? `${week ? "" : `${range} · `}${shows.length} shows · ${count} performances` : "",
    crumbs: [{ name: c.hub, href: `/${citySlug}/` }, { name: crumb }], body, jsonld
  });
}

// What the picture of the week needs (api/og.js): kind "musicals" or "plays". Null when there is nothing to draw.
export function weekPicture(citySlug, kind, data, opts = {}) {
  const m = weekModel(citySlug, data, opts), list = (kind === "plays" ? m.others : m.musicals)
    .map(s => ({ title: s.title + (s.g?.offBroadway || s.g?.offWestEnd ? "\u00a0*" : ""), days: m.dates.map(d => (s.days[d] || []).filter(p => !p.sold).map(p => ({ text: cellTime(citySlug, p.time) + (p.until ? "+" : ""), matinee: !evening(p.time) }))) }))
    .filter(s => s.days.some(x => x.length));
  if (!list.length) return null;
  return {
    blue: citySlug === "new-york", title: `${AREA[citySlug]} ${kind === "plays" ? "plays & more" : "musicals"}`,
    sub: `${weekday(m.dates[0])} ${longDate(m.dates[0])} to ${weekday(m.dates[m.dates.length - 1])} ${longDate(m.dates[m.dates.length - 1])} ${m.dates[m.dates.length - 1].slice(0, 4)}`,
    days: m.dates.map((d, i) => ({ name: dayName(d), date: shortDate(d), on: list.filter(s => s.days[i].length).length })),
    example: citySlug === "london" ? ["14:30", "19:30"] : ["2:00", "8:00"],
    star: list.some(s => s.title.endsWith("\u00a0*")) ? `* ${citySlug === "london" ? "Off-West End" : "Off-Broadway"}.` : "",
    rows: list, page: `${SITE.replace("https://", "")}/${citySlug}/${WEEK_SLUG}`, home: SITE.replace("https://", ""),
    checked: m.refreshedAt ? longDate(m.refreshedAt.slice(0, 10)) + " " + m.refreshedAt.slice(0, 4) : ""
  };
}
