import { createHash, randomBytes } from "node:crypto";
import { SITE, normalizePlan, storePlan, loadPlan, planTitle, cityShort, fmtDay, rangeLabel, isRealDate, RateLimited } from "./plans.js";
import { sql, originAllowed, hashIp, EMAIL } from "./feedback.js";
import { guideEntryFor } from "./site-pages.js";

// "Email me my plan" in "Your plan is ready" (2 Jan 2027, Yuval's choice: the free step before any paid test).
//   POST /api/plan?email=1  {email, remind, news: "" | "london" | "broadway" | "both", website(honeypot), plan}  -> {ok:true, reminder}
//   /email/stop?t=<token>   asks, then deletes the address (api/pages.js?type=email-stop)
//   /api/stats?report=emails  nightly: sends the reminders that are due and deletes what is no longer needed
// What is kept (Neon, table plan_emails, made on first use):
//   - neither box ticked: the plan is sent once and the address is NOT stored;
//   - "Remind me": the address, the plan's code and the day to send on, until that one reminder has gone;
//   - "Be a member" (Yuval, 2 Jan 2027: "updates about closing shows and new releases"): the address and the
//     city or cities, until the person stops it. No account, no password. Nothing sends the updates yet.
//   Salted hashes of the address and the connection, for the limits below, go after two days.
// The links in the email go to our own pages, never straight to a seller.
// The email names a show only from our own guide, never with words the browser sent: otherwise anyone
// could make this site send their own text to a stranger.

export const LIMITS = { ipHour: 5, addressDay: 3, allDay: 60 }; // Resend's free plan sends 100 a day, our reports included
const DAY = 86400000;
const SESSIONS = ["morning", "matinee", "early", "evening", "late"];
const LABEL = { morning: "Morning", matinee: "Matinee", early: "Early evening", evening: "Evening", late: "Late evening" };
const CITY_SLUG = { london: "london", broadway: "new-york" };
const NEWS = { london: "London", broadway: "New York", both: "London and New York" };
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ymd = ms => new Date(ms).toISOString().slice(0, 10);

// Two weeks before the trip; for a trip sooner than that, three days before. "" = too close for a reminder.
export function remindOn(start, now = Date.now()) {
  if (!isRealDate(start)) return "";
  const at = Date.parse(start), today = ymd(now);
  const early = ymd(at - 14 * DAY), late = ymd(at - 3 * DAY);
  return early > ymd(now + 2 * DAY) ? early : late > today ? late : "";
}

export function validateRequest(body) {
  if (!body || typeof body !== "object") return { ok: false, error: "Invalid request" };
  if (typeof body.website === "string" && body.website.trim()) return { ok: false, spam: true };
  const email = typeof body.email === "string" ? body.email.trim() : "";
  if (!email || email.length > 254 || !EMAIL.test(email)) return { ok: false, error: "That email address doesn't look right." };
  let plan;
  try { plan = normalizePlan(body.plan); } catch (e) { return { ok: false, error: e.message }; }
  return { ok: true, value: { email, plan, remind: body.remind === true, news: Object.hasOwn(NEWS, body.news) ? body.news : "" } };
}

// ---------- storage ----------
// `q` is the sql tag, so the statements can be run on any Postgres in a check.
export function sqlStore(q) {
  let ready;
  const table = () => ready ||= q`CREATE TABLE IF NOT EXISTS plan_emails (
      id bigserial PRIMARY KEY,
      created_at timestamptz NOT NULL DEFAULT now(),
      email text NOT NULL DEFAULT '',
      email_hash text NOT NULL DEFAULT '',
      ip_hash text NOT NULL DEFAULT '',
      token text NOT NULL DEFAULT '',
      plan_code text NOT NULL DEFAULT '',
      trip_start date,
      remind_on date,
      remind boolean NOT NULL DEFAULT false,
      news text NOT NULL DEFAULT '',
      reminded_at timestamptz
    )`.catch(err => { ready = undefined; throw err; });
  return {
    async recent(emailHash, ipHash) {
      await table();
      const r = await q`SELECT count(*) FILTER (WHERE ip_hash = ${ipHash} AND created_at > now() - interval '1 hour')::int AS ip,
        count(*) FILTER (WHERE email_hash = ${emailHash})::int AS address, count(*)::int AS "all"
        FROM plan_emails WHERE created_at > now() - interval '1 day'`;
      return r[0];
    },
    async add(x) {
      const r = await q`INSERT INTO plan_emails (email, email_hash, ip_hash, token, plan_code, trip_start, remind_on, remind, news)
        VALUES (${x.email}, ${x.emailHash}, ${x.ipHash}, ${x.token}, ${x.code}, ${x.start}, ${x.remindOn || null}, ${x.remind}, ${x.news}) RETURNING id`;
      return r[0].id;
    },
    // The email could not be sent: forget the address, keep the attempt for the limits.
    async drop(id) { await q`UPDATE plan_emails SET email = '', token = '', plan_code = '', remind = false, news = '', remind_on = NULL WHERE id = ${id}`; },
    // Deletes the address behind this link from every request made with it.
    async stop(token) {
      await table();
      await q`UPDATE plan_emails SET email = '', token = '', plan_code = '', remind = false, news = '', remind_on = NULL
        WHERE email <> '' AND lower(email) = (SELECT lower(email) FROM plan_emails WHERE token = ${token} AND email <> '' LIMIT 1)`;
    },
    async due(today) {
      await table();
      return q`SELECT id, email, token, plan_code AS code, news FROM plan_emails
        WHERE remind AND reminded_at IS NULL AND email <> '' AND remind_on <= ${today} AND trip_start > ${today} ORDER BY remind_on, id LIMIT 30`;
    },
    // Marked before sending, so two runs at once can't send it twice. false = another run has it.
    async claim(id) { return (await q`UPDATE plan_emails SET reminded_at = now() WHERE id = ${id} AND reminded_at IS NULL AND email <> '' RETURNING id`).length > 0; },
    async unclaim(id) { await q`UPDATE plan_emails SET reminded_at = NULL WHERE id = ${id}`; },
    async clean(today) {
      await table();
      await q`UPDATE plan_emails SET email = '', token = '', plan_code = '' WHERE email <> '' AND news = '' AND (reminded_at IS NOT NULL OR NOT remind OR trip_start <= ${today})`;
      await q`UPDATE plan_emails SET plan_code = '' WHERE plan_code <> '' AND (reminded_at IS NOT NULL OR trip_start <= ${today})`;
      await q`UPDATE plan_emails SET email_hash = '', ip_hash = '' WHERE (email_hash <> '' OR ip_hash <> '') AND created_at < now() - interval '2 days'`;
    }
  };
}
let store_;
const store = () => store_ ||= sqlStore(sql());
const hashEmail = e => createHash("sha256").update((process.env.FEEDBACK_SALT || "musical-trip-planner-plan-email") + "|" + e.toLowerCase()).digest("hex").slice(0, 32);
const newToken = () => randomBytes(18).toString("base64url");

// ---------- the emails ----------
const link = (path, source) => `${SITE}${path}?utm_source=${source}`;

function planLines(plan) {
  const city = CITY_SLUG[plan.city], out = [];
  for (const date of Object.keys(plan.choices).sort()) for (const sess of SESSIONS) {
    const c = plan.choices[date][sess];
    if (!c) continue;
    const g = guideEntryFor(city, c.name);
    const part = g?.parts === 2 ? (sess === "morning" || sess === "matinee" || new Date(date + "T12:00:00Z").getUTCDay() === 4 ? "Part One" : "Part Two") : "";
    out.push({
      when: `${fmtDay(date)} · ${LABEL[sess]}${/^\d{1,2}:\d{2}$/.test(c.time) ? " " + c.time : ""}`,
      name: g ? g.title + (part ? `, ${part}` : "") : "A show that is not in our guide (see your plan)",
      venue: g?.venue || "", path: g ? `/${city}/${g.id}/` : ""
    });
  }
  return out;
}

export function buildEmail({ plan, code, token = "", remind = "", news = "", reminder = false, now = Date.now() }) {
  const source = reminder ? "plan-reminder" : "plan-email";
  const city = cityShort(plan.city), rows = planLines(plan), planUrl = link(`/plan/${code}`, source);
  const days = Math.round((Date.parse(plan.ranges[0].start) - Date.parse(ymd(now))) / DAY);
  const subject = reminder ? `Your ${city} trip starts in ${days} day${days === 1 ? "" : "s"}` : `Your plan: ${planTitle(plan)}`;
  const intro = reminder
    ? "You asked us to remind you before your trip. Times can change, so check each show before you go, and book what is still missing."
    : "Here is the plan you made. Keep this email: the button opens your plan on any phone or computer, with a ticket link for your shows.";
  const will = [remind && !reminder ? `one reminder on ${fmtDay(remind, { year: true })}` : "", news ? `member updates about closing shows and new releases in ${NEWS[news]}, once a week at most` : ""].filter(Boolean).join(" and ");
  const stop = token ? `${SITE}/email/stop?t=${token}` : "";
  const why = will ? `You also asked for ${will}. Changed your mind, or wasn't it you?` : stop ? "" : reminder
    ? "This was the one reminder you asked for. We have now deleted your email address."
    : "This is the only email we send you, and we have not kept your address. Wasn't it you? Someone typed your address by mistake; there is nothing to do.";
  const heading = `${city}, ${rangeLabel(plan.ranges)}`;
  const text = `${heading}\n\n${intro}\n\n${rows.map(r => `${r.when}\n${r.name}${r.venue ? `, ${r.venue}` : ""}`).join("\n\n")}\n\nOpen your plan: ${planUrl}\n\n` +
    `Made with Musical Trip Planner, by Yuval and Liesl. Questions? Just reply.\n${why}${stop ? ` Stop these emails and delete my address: ${stop}` : ""}\n`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(subject)}</title></head>` +
    `<body style="margin:0;padding:20px 12px;background:#f5f1e8;font-family:Arial,Helvetica,sans-serif;color:#181818"><div style="max-width:560px;margin:0 auto;background:#fffdf8;border:1px solid #ddd6ca;border-radius:14px;overflow:hidden">` +
    `<div style="background:#17130f;padding:20px 22px;color:#fffdf8"><div style="font:bold 13px Georgia,serif;color:#d6a860;letter-spacing:.04em">MUSICAL TRIP PLANNER</div><h1 style="margin:10px 0 0;font:bold 25px/1.2 Georgia,serif">${esc(heading)}</h1></div>` +
    `<div style="padding:18px 22px"><p style="margin:0 0 14px;font-size:15px;line-height:1.5">${esc(intro)}</p>` +
    rows.map(r => `<div style="padding:11px 0;border-top:1px solid #e8e1d5"><div style="font-size:13px;color:#6b665f">${esc(r.when)}</div><div style="font-size:17px;font-weight:bold;margin:2px 0">${r.path ? `<a href="${esc(link(r.path, source))}" style="color:#7c2d12">${esc(r.name)}</a>` : esc(r.name)}</div>${r.venue ? `<div style="font-size:14px;color:#6b665f">${esc(r.venue)}</div>` : ""}</div>`).join("") +
    `<p style="margin:18px 0 6px"><a href="${esc(planUrl)}" style="display:inline-block;background:#1f4b3f;color:#fff;text-decoration:none;font-weight:bold;font-size:16px;padding:13px 22px;border-radius:10px">Open my plan</a></p></div>` +
    `<div style="padding:14px 22px;border-top:1px solid #e8e1d5;font-size:12px;line-height:1.5;color:#6b665f">Made with Musical Trip Planner, by Yuval and Liesl. Questions? Just reply.<br>${esc(why)}${stop ? ` <a href="${esc(stop)}" style="color:#7c2d12">Stop these emails and delete my address</a>` : ""}</div></div></body></html>`;
  return { subject, text, html, stop };
}

async function send(to, mail, fetchImpl) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("RESEND_API_KEY is not configured");
  // The same verified domain as the feedback emails, under a name that fits.
  const domain = /@([a-z0-9.-]+)/i.exec(process.env.FEEDBACK_FROM || "")?.[1] || "musicaltripplanner.com";
  const payload = { from: `Musical Trip Planner <plans@${domain}>`, to: [to], reply_to: "info@musicaltripplanner.com", subject: mail.subject, text: mail.text, html: mail.html };
  if (mail.stop) payload.headers = { "List-Unsubscribe": `<${mail.stop}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };
  const r = await fetchImpl("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(8000)
  });
  if (!r.ok) throw new Error(`Resend ${r.status}`);
}

// ---------- POST /api/plan?email=1 ----------
export async function handlePlanEmail(req, res, { db, savePlan = storePlan, fetchImpl = fetch, now = Date.now() } = {}) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "Method not allowed" }); }
  if (!originAllowed(req.headers.origin)) return res.status(403).json({ error: "Please use the button on musicaltripplanner.com" });
  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = null; } }
  const v = validateRequest(body);
  if (v.spam) return res.status(200).json({ ok: true, reminder: "" });
  if (!v.ok) return res.status(400).json({ error: v.error });
  const { email, plan, news } = v.value;
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket?.remoteAddress || "";
  const failed = "Sorry, the email could not be sent. Your plan is still saved here; you can also save it as a PDF below.";
  try {
    db ||= store();
    const emailHash = hashEmail(email), ipHash = hashIp(ip);
    const used = await db.recent(emailHash, ipHash);
    if (used.ip >= LIMITS.ipHour || used.address >= LIMITS.addressDay) return res.status(429).json({ error: "We have already sent several emails. Please check your spam folder, or try again later." });
    if (used.all >= LIMITS.allDay) { console.error("plan email: daily limit reached"); return res.status(429).json({ error: "We can't send more emails today. You can save your plan as a PDF below." }); }
    const on = v.value.remind ? remindOn(plan.ranges[0].start, now) : "";
    const keep = !!(on || news), token = keep ? newToken() : "";
    const code = await savePlan(plan, ip);
    const id = await db.add({ email: keep ? email : "", emailHash, ipHash, token, code: on ? code : "", start: plan.ranges[0].start, remindOn: on, remind: !!on, news });
    try { await send(email, buildEmail({ plan, code, token, remind: on, news, now }), fetchImpl); }
    catch (err) { console.error("plan email failed", err?.message || err); await db.drop(id); return res.status(502).json({ error: failed }); }
    return res.status(200).json({ ok: true, reminder: on });
  } catch (err) {
    if (err instanceof RateLimited) return res.status(429).json({ error: err.message });
    console.error("plan email failed", err?.message || err);
    return res.status(500).json({ error: failed });
  }
}

// ---------- nightly ----------
export async function runReminders({ db, load = loadPlan, fetchImpl = fetch, now = Date.now() } = {}) {
  db ||= store();
  const today = ymd(now), out = { sent: 0, failed: 0 };
  for (const r of await db.due(today)) {
    if (!(await db.claim(r.id))) continue;
    try {
      const found = await load(r.code);
      if (!found) throw new Error("plan not found");
      await send(r.email, buildEmail({ plan: found.plan, code: r.code, token: r.news ? r.token : "", news: r.news, reminder: true, now }), fetchImpl);
      out.sent++;
    } catch (err) { out.failed++; console.error("reminder failed", err?.message || err); await db.unclaim(r.id); } // tried again the next night
  }
  await db.clean(today);
  return out;
}

// ---------- /email/stop ----------
// Opening the link only asks: mail programs open links by themselves. The button, or the mail program's own
// "Unsubscribe" (a POST to the same address), deletes. No counter on this page, so the link stays private.
export async function handleStop(req, res, { db } = {}) {
  const token = String(req.query?.t || "");
  const good = /^[A-Za-z0-9_-]{24}$/.test(token);
  let title = "Stop these emails?", say = "We will delete your email address and send you nothing more. Your plan and its link keep working.", status = 200;
  const ask = good && req.method !== "POST";
  if (!good) { title = "This link is not complete"; say = 'Please open it again from the email, or write to <a href="mailto:info@musicaltripplanner.com">info@musicaltripplanner.com</a> and we will delete your address.'; status = 400; }
  else if (!ask) {
    try { await (db || store()).stop(token); title = "Done"; say = "Your email address is deleted. We won't email you again."; }
    catch (err) { console.error("email stop failed", err?.message || err); status = 500; title = "That did not work"; say = 'Please try again in a minute, or write to <a href="mailto:info@musicaltripplanner.com">info@musicaltripplanner.com</a>.'; }
  }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex");
  return res.status(status).send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} | Musical Trip Planner</title>` +
    `<style>body{margin:0;padding:40px 16px;background:#f5f1e8;color:#181818;font:16px/1.5 system-ui,sans-serif}main{max-width:460px;margin:0 auto;background:#fffdf8;border:1px solid #ddd6ca;border-radius:16px;padding:24px}h1{font:700 27px/1.2 Georgia,serif;margin:0 0 10px}button{min-height:48px;padding:0 20px;border:0;border-radius:10px;background:#1f4b3f;color:#fff;font:inherit;font-weight:700;cursor:pointer}a{color:#7c2d12}</style></head>` +
    `<body><main><h1>${title}</h1><p>${say}</p>${ask ? `<form method="post" action="/email/stop?t=${token}"><button>Stop and delete my address</button></form>` : ""}<p><a href="/">Back to Musical Trip Planner</a></p></main></body></html>`);
}
