// Ticketmaster's answers, kept in the database (Neon table tm_answers) so that every server shares
// them and they survive a new deployment. Ticketmaster allows 5,000 lookups a day by default. Until
// 30 Dec 2026 each server kept its own answers in memory only: every merge emptied them, a "this
// weekend" page asked over a hundred times, and that morning Ticketmaster refused every lookup and
// the show pages lost their Ticketmaster buttons.
// SeatPlan's show list and dates with tickets are kept here too (lib/seatplan.js,
// lib/seatplan-availability.js); their keys start with "seatplan-".
// Never throws and never waits long: without a database the site works as before, from memory.
import { neon } from "@neondatabase/serverless";

export const TM_KEEP_DAYS = 3;     // how old an answer may be when Ticketmaster refuses
const TIMEOUT_MS = 1500;

let client, ready;
function db() {
  if (!client) client = neon(process.env.DATABASE_URL);
  return client;
}
function ensure() {
  if (!ready) ready = db()`CREATE TABLE IF NOT EXISTS tm_answers (key text PRIMARY KEY, data jsonb NOT NULL, at timestamptz NOT NULL DEFAULT now())`
    .catch(err => { ready = undefined; throw err; });
  return ready;
}
async function soon(work, what) {
  let timer;
  try { return await Promise.race([work(), new Promise((_, no) => { timer = setTimeout(() => no(new Error("timeout")), TIMEOUT_MS); })]); }
  catch (err) { console.error(`kept answers: ${what} failed`, err?.message || err); return null; }
  finally { clearTimeout(timer); }
}
export const tmStore = {
  async get(key) {
    if (!process.env.DATABASE_URL) return null;
    return soon(async () => {
      await ensure();
      const r = await db()`SELECT data, at FROM tm_answers WHERE key = ${key}`;
      return r[0] ? { value: r[0].data, at: new Date(r[0].at).getTime() } : null;
    }, "read");
  },
  async put(key, value) {
    if (!process.env.DATABASE_URL) return;
    await soon(async () => {
      await ensure();
      await db()`INSERT INTO tm_answers (key, data, at) VALUES (${key}, ${JSON.stringify(value)}::jsonb, now())
        ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, at = now()`;
      await db()`DELETE FROM tm_answers WHERE at < now() - ${TM_KEEP_DAYS + 1} * interval '1 day'`;
    }, "write");
  }
};
