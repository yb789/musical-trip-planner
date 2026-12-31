// Opening screen + "Help me choose" show helper.
// Routes: #/start (opening screen), #/helper (quiz), #/helper/results (shortlist), #/plan (planner).
// Show descriptions and tags come from window.SHOW_GUIDE (data/shows-*.json, inlined at build time).
// When live schedules are loaded, recommendations are limited to shows actually playing on the trip dates.
(() => {
  const GUIDE = window.SHOW_GUIDE || { london: { shows: [] }, broadway: { shows: [] } };
  const CITIES = ['london', 'broadway'];
  const KEY = 'musicalPlannerHelper';
  const $id = id => document.getElementById(id);
  const h = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const QUESTIONS = [
    { key: 'who', q: 'Who’s coming?', opts: [
      // 4 Dec 2026: "Just me" and "The two of us" changed nothing or guessed at taste (a couple was
      // nudged to sad shows). Who is coming now only decides what is suitable; taste is question 2.
      ['adults', 'Just adults', 'On your own, as a couple or with friends: nothing is off the table'],
      ['teens', 'With teenagers', 'Ages 12 and up: no adults-only shows'],
      ['family', 'With children', 'Needs to work for under-12s'],
      ['group', 'A group celebration', 'A birthday or a big night out: something fun to share']] },
    // multi: up to two answers (3 Dec 2026). One mood alone left most shows level on points.
    { key: 'vibe', q: 'What kind of night out?', multi: 2, opts: [
      ['spectacle', 'Big spectacle', 'Huge sets, effects and wow moments'],
      ['feelgood', 'Feel-good songs you know', 'Sing along, leave smiling'],
      ['emotional', 'A moving story', 'A score and story that stay with you'],
      // 4 Dec 2026: "Funny and irreverent" (tag edgy) held both comedies and dark shows such as
      // Cabaret and The Lost Boys. Two moods now: comedy and dark.
      ['comedy', 'Laugh-out-loud comedy', 'Silly, sharp or cheeky'],
      ['dark', 'Dark and gripping', 'Thrillers, villains and stories with bite']] },
    // The guide's `familiar` flag says how famous a show is, not how new: the choices say so now.
    { key: 'known', q: 'Famous titles, or hidden gems?', opts: [
      ['classic', 'Famous titles', 'The big names most people have heard of'],
      ['new', 'Hidden gems', 'Lesser-known shows, many of them newer'],
      ['either', 'Surprise me', 'A mix of both']] }
    // 14 Dec 2026: the fourth question ("How many shows are you planning to see?") is gone. It only set
    // the length of the list, and the daily email showed visitors leaving before the end. The shortlist
    // now shows the best matches (up to SHOW_FIRST) with a button for the rest.
  ];
  const SHOW_FIRST = 6, SHOW_MAX = 12, AT_LEAST = 3;
  const VIBE_WHY = { spectacle: 'big spectacle', feelgood: 'feel-good', emotional: 'a moving story', comedy: 'a comedy', dark: 'dark and gripping' };
  const VIBE_PILL = { spectacle: 'Spectacle', feelgood: 'Feel-good', emotional: 'Moving', comedy: 'Comedy', dark: 'Dark' };
  const AUD_PILL = { family: 'Family-friendly', teens: 'Teens and up', adults: 'Adults' };
  const WHO_LBL = { adults: 'just adults', teens: 'with teenagers', family: 'with children', group: 'a group celebration' };
  const KNOWN_LBL = { classic: 'famous titles', new: 'hidden gems', either: 'famous or not' };
  const VIBES = Object.keys(VIBE_WHY);
  // The moods chosen in the quiz, as a list (older visits saved a single one).
  // An answer saved before 4 Dec 2026 may say 'edgy' (now 'comedy').
  const vibesOf = a => (Array.isArray(a.vibe) ? a.vibe : a.vibe ? [a.vibe] : []).map(v => v === 'edgy' ? 'comedy' : v).filter((v, i, l) => VIBES.includes(v) && l.indexOf(v) === i).slice(0, 2);
  // Steps are counted without anything personal (static/events.js); see lib/events.js for the names.
  const track = (ev, extra) => { try { window.mtpTrack && window.mtpTrack(ev, { city: hs.city, ...(extra || {}) }); } catch {} };

  // ---------- state ----------
  // Show kinds the visitor wants in the planner. Musicals are always on; plays, spectaculars and
  // family shows are opt-in on the opening screen and remembered in this browser.
  // 'radiocity' (Yuval, 31 Oct 2026) is a New York-only box: every Ticketmaster event at Radio City Music
  // Hall, plus the Rockettes' Christmas Spectacular (guide field venueBox), which is also a spectacular.
  // 'offbroadway' (Yuval, 1 Nov 2026) is New York-only too: Off-Broadway musicals (guide field offBroadway)
  // appear only when it is ticked. An Off-Broadway show of another kind (Masquerade, a spectacular) shows
  // with either its own kind's box or this one.
  const KINDS = [['musical', 'Musicals'], ['offbroadway', 'Off-Broadway', 'broadway'], ['play', 'Plays'], ['spectacular', 'Spectaculars & concerts'], ['family', 'Family shows'], ['radiocity', 'Radio City Music Hall', 'broadway']];
  const kindsFor = city => KINDS.filter(k => !k[2] || k[2] === city);
  // Show types the quiz answers point to (Yuval, 4 Dec 2026: he chose "Big spectacle" and found
  // Spectaculars unticked in the planner). Going on to the planner ticks them; Musicals stay on,
  // and a box the visitor ticked themselves is never unticked here.
  const kindsFromAnswers = a => [...(vibesOf(a).includes('spectacle') ? ['spectacular'] : []), ...(a.who === 'family' ? ['family'] : [])];
  const hs = { city: 'london', step: 0, ans: {}, short: { london: [], broadway: [] }, hearts: new Set(), screen: '', kinds: ['musical'], seed: 0 };
  try {
    const x = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (CITIES.includes(x.city)) hs.city = x.city;
    else if (typeof state !== 'undefined' && CITIES.includes(state.city)) hs.city = state.city;
    if (x.ans && typeof x.ans === 'object') hs.ans = x.ans;
    const v = vibesOf(hs.ans);
    if (v.length) hs.ans.vibe = v; else delete hs.ans.vibe;
    // 'Just me' and 'The two of us' (before 4 Dec 2026) are both 'Just adults' now.
    if (hs.ans.who === 'solo' || hs.ans.who === 'couple') hs.ans.who = 'adults';
    if (Number.isInteger(x.seed) && x.seed > 0) hs.seed = x.seed;
    for (const c of CITIES) if (Array.isArray(x.short?.[c])) hs.short[c] = x.short[c].filter(v => typeof v === 'string');
    if (Array.isArray(x.kinds)) hs.kinds = ['musical', ...x.kinds.filter(k => k !== 'musical' && KINDS.some(([id]) => id === k))];
  } catch {}
  // Shows level on points are put in an order of this browser's own (see rank), not by alphabet.
  const newSeed = () => 1 + Math.floor(Math.random() * 2147483646);
  if (!hs.seed) hs.seed = newSeed();
  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify({ city: hs.city, ans: hs.ans, short: hs.short, kinds: hs.kinds, seed: hs.seed })); } catch {}
  }

  // ---------- matching live show names to guide entries ----------
  function key(s) {
    return String(s || '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/&/g, 'and')
      .replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '').replace(/(anewmusical|themusical|musical)$/, '');
  }
  for (const c of CITIES) for (const g of GUIDE[c]?.shows || []) g._keys = [...new Set([g.title, ...(g.match || [])].map(key).filter(Boolean))];
  const guide = city => GUIDE[city]?.shows || [];
  const byId = (city, id) => guide(city).find(g => g.id === id);
  function entryForName(city, name) {
    const k = key(name);
    if (!k) return null;
    return guide(city).find(g => g._keys.includes(k)) || guide(city).find(g => g._keys.some(x => x.length > 5 && k.length > 5 && (x.includes(k) || k.includes(x)))) || null;
  }
  // Used by the planner's hover tooltip to show our own description of a show.
  // Kind of a live show: the schedule's own tag, else the guide's, else musical.
  function kindOfName(name) {
    try { const m = typeof showMeta === 'function' ? showMeta(name) : null; if (m && m.kind) return m.kind; } catch {}
    const g = window.mhGuideEntry(name);
    return (g && g.kind) || 'musical';
  }
  window.mhKindOf = kindOfName;
  // Concerts share the "Spectaculars & concerts" box in London; in New York they all come from Radio
  // City Music Hall and belong to the "Radio City Music Hall" box.
  const curCity = () => (typeof state !== 'undefined' && CITIES.includes(state.city)) ? state.city : hs.city;
  const concertBox = () => (curCity() === 'broadway' ? 'radiocity' : 'spectacular');
  const boxOf = k => (k === 'concert' ? concertBox() : k);
  window.mhKindAllowed = name => {
    const g = window.mhGuideEntry(name);
    const k = kindOfName(name);
    if (g && g.offBroadway && curCity() === 'broadway') {
      if (hs.kinds.includes('offbroadway')) return true;
      if (k === 'musical') return false;
    }
    if (hs.kinds.includes(boxOf(k))) return true;
    return !!(g && g.venueBox && hs.kinds.includes(g.venueBox));
  };
  window.mhConcertsAllowed = () => hs.kinds.includes(concertBox());
  window.mhExtraKinds = () => hs.kinds.some(k => k !== 'musical' && kindsFor(curCity()).some(([id]) => id === k));
  // The date dialog (6 Nov 2026, Yuval) shows the chosen show types and lets the visitor change them
  // before pressing Continue. Same list and storage as the start screen's tick boxes.
  window.mhKindChoices = city => kindsFor(CITIES.includes(city) ? city : curCity()).map(([id, label]) => ({ id, label, on: hs.kinds.includes(id) }));
  window.mhSetKind = (id, on) => {
    if (id === 'musical' || !KINDS.some(([k]) => k === id)) return;
    hs.kinds = on ? [...new Set([...hs.kinds, id])] : hs.kinds.filter(k => k !== id);
    persist();
    try { if (state.start && state.end) refreshPlanner(); } catch {}
    document.dispatchEvent(new CustomEvent('mh-kinds-change'));
  };
  // The box that has to be ticked for this show to appear ("Find a show" in the planner offers it).
  window.mhKindBoxFor = name => {
    const g = window.mhGuideEntry(name);
    const k = kindOfName(name);
    const id = g && g.offBroadway && curCity() === 'broadway' && k === 'musical' ? 'offbroadway' : boxOf(k);
    const row = kindsFor(curCity()).find(([x]) => x === id);
    return row ? { id, label: row[1] } : null;
  };
  window.mhGuideEntry = name => {
    const city = (typeof state !== 'undefined' && CITIES.includes(state.city)) ? state.city : hs.city;
    return entryForName(city, name) || entryForName(city === 'london' ? 'broadway' : 'london', name);
  };
  // The guide shows with a performance on the trip's own dates (14 Dec 2026: it used to take every show
  // the schedule named, which could include one with no performance between the trip's first and last day).
  function liveKeys(city) {
    try {
      if (!state.start || !state.end) return null;
      const sched = state.data?.[city]?.schedule;
      if (!sched || !Object.keys(sched).length) return null;
      const set = new Set();
      for (const [date, list] of Object.entries(sched)) {
        if (date < state.start || date > state.end) continue;
        for (const e of list || []) { const g = e && entryForName(city, e[0]); if (g) set.add(g.id); }
      }
      return set.size ? set : null;
    } catch { return null; }
  }
  const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  // The quiz recommends musicals only (plays and spectaculars are opt-in extras in the planner).
  const isMusical = g => !g.kind || g.kind === 'musical';
  // Off-Broadway musicals are in the planner only when that box is ticked, so the quiz leaves them
  // out otherwise: a suggested show must not be missing from the planner.
  const kindOk = (city, g) => isMusical(g) && !(city === 'broadway' && g.offBroadway && !hs.kinds.includes('offbroadway'));
  function candidates(city) {
    const live = liveKeys(city);
    if (live) return { list: guide(city).filter(g => kindOk(city, g) && live.has(g.id)), live: true };
    const t = todayISO();
    return { list: guide(city).filter(g => kindOk(city, g) && !g.closed && g.status !== 'upcoming' && !(g.bookingUntil && g.bookingUntil < t)), live: false };
  }

  // A number from the browser's seed and a show's id: the same order on every redraw, a different
  // one in another browser.
  function mix(seed, id) {
    let x = 2166136261 ^ seed;
    const str = String(id);
    for (let i = 0; i < str.length; i++) { x ^= str.charCodeAt(i); x = Math.imul(x, 16777619); }
    x ^= x >>> 13; x = Math.imul(x, 0x5bd1e995);
    return (x ^ (x >>> 15)) >>> 0;
  }
  // A limited run that ends within eight weeks: the last chance to see it.
  function endsSoon(g) {
    if (!g.limitedRun || !g.bookingUntil) return '';
    const t = todayISO();
    const d = new Date(); d.setDate(d.getDate() + 56);
    const lim = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return g.bookingUntil >= t && g.bookingUntil <= lim ? g.bookingUntil : '';
  }

  // Points per show from the answers (rewritten 14 Dec 2026, Yuval: the suggestions were "not always
  // logical"). What changed:
  // - The moods decide first. A show that has none of the chosen moods is never listed as a match; it can
  //   only fill a short list, under its own heading ("Close, but not an exact match").
  // - With two moods, the list takes turns between them, so "dark + comedy" no longer gives five comedies.
  // - Adults-only shows are left out for children and teenagers (not just pushed down). With children, a
  //   show pitched at teens and up is not a match either; it can only fill a short list.
  // - Famous or hidden gem only orders shows within the same mood match.
  // Shows level on points: a limited run about to end comes first, the rest in this browser's own order.
  function rank(city) {
    const a = hs.ans;
    const moods = vibesOf(a);
    const { list, live } = candidates(city);
    const young = a.who === 'family' || a.who === 'teens';
    const scored = list.filter(g => !(young && g.audience === 'adults')).map(g => {
      let score = 0; const fit = [], miss = [];
      const gv = g.vibes || [];
      const hits = moods.filter(v => gv.includes(v));
      const other = gv.filter(v => !moods.includes(v)).map(v => VIBE_WHY[v])[0];
      for (const v of moods) {
        if (gv.includes(v)) fit.push(VIBE_WHY[v]);
        else if (moods.length === 1 || !hits.length) miss.push(`not ${VIBE_WHY[v]}${other ? ` (more ${other})` : ''}`);
      }
      score += hits.length * 10;
      if (a.who === 'family') {
        if (g.audience === 'family') { score += 4; fit.push('good for families'); }
        else { score -= 4; miss.push('better for ages 12 and up'); }
      }
      if (a.who === 'teens' && g.audience === 'teens') { score += 1; fit.push('pitched at teens and up'); }
      if (a.who === 'group' && gv.some(v => v === 'feelgood' || v === 'comedy' || v === 'spectacle')) { score += 1; fit.push('fun to share'); }
      if (a.known === 'classic') { if (g.familiar) { score += 3; fit.push('a famous title'); } else miss.push('less well known'); }
      if (a.known === 'new') { if (!g.familiar) { score += 3; fit.push('a hidden gem'); } else miss.push('a famous title, not a hidden gem'); }
      return { g, score, hits, fit, miss, soon: endsSoon(g), order: mix(hs.seed, g.id) };
    });
    scored.sort((x, y) => y.score - x.score || (x.soon || '9').localeCompare(y.soon || '9') || x.order - y.order || x.g.title.localeCompare(y.g.title));
    // A match has one of the moods and, for a family, suits children. The rest can only fill a short list.
    const isMatch = x => x.hits.length > 0 && !(a.who === 'family' && x.g.audience !== 'family');
    const matches = scored.filter(isMatch);
    // Two moods: shows with both first, then one from each mood in turn (each in points order).
    let ordered = matches;
    if (moods.length === 2) {
      const both = matches.filter(x => x.hits.length === 2);
      const lanes = moods.map(m => matches.filter(x => x.hits.length === 1 && x.hits[0] === m));
      ordered = [...both];
      while (lanes[0].length || lanes[1].length) for (const l of lanes) if (l.length) ordered.push(l.shift());
    }
    const close = scored.filter(x => !isMatch(x)).slice(0, Math.max(0, AT_LEAST - ordered.length));
    for (const x of close) x.close = true;
    const limit = hs.more ? SHOW_MAX : SHOW_FIRST;
    return { items: [...ordered.slice(0, limit), ...close], more: Math.max(0, Math.min(SHOW_MAX, ordered.length) - limit), exact: ordered.length, live, total: list.length };
  }
  // One line per show: everything matched, or what matched and what did not.
  function whyLine(x, city) {
    if (!x.fit.length && !x.miss.length) return `one of the musicals playing in ${cityName(city)}`;
    if (!x.miss.length) return `matches all your answers: ${x.fit.join(', ')}`;
    if (!x.fit.length) return `${x.miss.join(', ')}`.replace(/^./, c => c.toUpperCase());
    return `${x.fit.join(', ')}. But ${x.miss.join(', ')}`;
  }

  // ---------- overlay ----------
  const overlay = document.createElement('div');
  overlay.id = 'helperOverlay';
  overlay.className = 'mh-overlay hidden';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'mhTitle');
  overlay.innerHTML = `<div class="mh-top"><div class="wrap"><p class="mh-brand">Musical Trip Planner</p><div class="mh-tag">West End &amp; Broadway, planned by date</div></div></div><div class="mh-scroll" id="mhScroll"><div id="mhBody"></div></div>`;
  document.body.appendChild(overlay);
  const body = $id('mhBody');

  const ICON_CAL = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#1f4b3f" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>';
  const ICON_SPARK = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#7c2d12" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4z"/><path d="M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/></svg>';
  const heart = on => `<svg viewBox="0 0 24 24" fill="${on ? '#7c2d12' : 'none'}" stroke="#7c2d12" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>`;
  const cityName = c => c === 'london' ? 'London' : 'New York';
  const fmtDate = iso => { try { return new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); } catch { return iso; } };

  function focusTitle() {
    const t = $id('mhTitle');
    $id('mhScroll').scrollTop = 0;
    if (t) t.focus({ preventScroll: true });
  }
  function savedShowCount() {
    try { return typeof savedSelectionSummary === 'function' ? savedSelectionSummary().shows : 0; } catch { return 0; }
  }

  // ---------- the opening screen (start screen "D", 15 Dec 2026) ----------
  // Yuval chose it from mock-ups: "Plan the shows for your trip", the city as two big cards (the small
  // switch was "not clear enough"), then two equal ways in. "By my dates" (the default: the planner is
  // the site's main idea) has the whole month as a calendar and one Plan button that opens the planner
  // with those dates, without the separate dates window. "By show" finds a show by name and lists its
  // next performances, each with its own ticket button, without asking for dates; "My dates" narrows
  // the list to the trip. Nothing pushes extra shows: free slots are not advertised here.
  const TAP = () => (window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches ? 'Tap' : 'Click');
  const isoOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoOf(d); };
  const rangeText = (a, b) => {
    if (!a) return '';
    if (!b || a === b) return fmtDate(a);
    const [ya, ma] = a.split('-'), [yb, mb] = b.split('-');
    return ya === yb && ma === mb ? `${Number(a.slice(8))}–${fmtDate(b)}` : `${fmtDate(a)} – ${fmtDate(b)}`;
  };
  hs.tab = 'dates';
  let tabByKey = false; // the arrow keys move between the tabs: focus stays on the tab
  hs.pick = { start: '', end: '' };
  hs.range = 'next';
  hs.show = null;
  // A trip remembered from an earlier visit (dates, even without a show) fills the calendar again.
  (function rememberTrip() {
    try {
      const t = JSON.parse(localStorage.getItem('musicalPlannerTrip') || 'null');
      if (t && CITIES.includes(t.city) && /^\d{4}-\d{2}-\d{2}$/.test(t.start || '') && /^\d{4}-\d{2}-\d{2}$/.test(t.end || '') && t.start >= todayISO()) {
        hs.pick = { start: t.start, end: t.end };
        if (!localStorage.getItem(KEY)) hs.city = t.city;
      }
    } catch {}
  })();
  hs.month = (hs.pick.start || todayISO()).slice(0, 7);
  const pickDone = () => !!(hs.pick.start && hs.pick.end);

  // The month calendar: one at a time on the screen (the "By my dates" tab, or inside a show's card).
  // The current month opens on this week and always shows five weeks, running on into the next month
  // (29 Dec 2026: at the end of December it was a page of grey past days). Every other month is shown whole.
  function calHtml() {
    const [y, m] = hs.month.split('-').map(Number);
    const first = new Date(y, m - 1, 1, 12);
    const lead = (first.getDay() + 6) % 7;
    const today = todayISO();
    const now = hs.month === today.slice(0, 7);
    const from = now ? addDays(today, -((new Date(today + 'T12:00:00').getDay() + 6) % 7)) : isoOf(first);
    const days = now ? 35 : new Date(y, m, 0).getDate();
    const to = addDays(from, days - 1);
    const { start, end } = hs.pick;
    const cells = [];
    if (!now) for (let i = 0; i < lead; i++) cells.push('<span class="mh-day-blank"></span>');
    for (let i = 0; i < days; i++) {
      const iso = addDays(from, i);
      const past = iso < today;
      const cls = ['mh-day'];
      if (past) cls.push('past');
      if (iso === today) cls.push('today');
      if (iso === start) cls.push('start');
      if (iso === end) cls.push('end');
      if (start && end && iso > start && iso < end) cls.push('in');
      const on = iso === start || iso === end || (start && end && iso > start && iso < end);
      const day = new Date(iso + 'T12:00:00');
      // Small words under the number: today, and the month's name on the day a new month starts.
      const tag = iso === today ? 'today' : now && !past && day.getDate() === 1 ? day.toLocaleDateString('en-GB', { month: 'short' }) : '';
      cells.push(`<button type="button" class="${cls.join(' ')}" data-act="day" data-date="${iso}"${past ? ' disabled' : ''} aria-pressed="${!!on}" aria-label="${h(day.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }))}">${day.getDate()}${tag ? `<small>${h(tag)}</small>` : ''}</button>`);
    }
    const canBack = hs.month > today.slice(0, 7);
    const monthOf = (d, opts) => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', opts);
    const toLabel = monthOf(to, { month: 'long', year: 'numeric' });
    const label = to.slice(0, 7) === hs.month ? toLabel : `${monthOf(today, { month: 'long' })} – ${toLabel}`;
    return `<div class="mh-cal" id="mhCal">
      <div class="mh-cal-head"><button type="button" id="mhPrev" data-act="month" data-step="-1" aria-label="Previous month"${canBack ? '' : ' disabled'}>‹</button><b id="mhMonth" aria-live="polite">${h(label)}</b><button type="button" id="mhNext" data-act="month" data-step="1" aria-label="Next month">›</button></div>
      <div class="mh-cal-wd" aria-hidden="true"><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span><span>Su</span></div>
      <div class="mh-cal-grid">${cells.join('')}</div>
    </div>`;
  }
  function pickHint() {
    if (!hs.pick.start) return `${TAP()} your first day`;
    if (!hs.pick.end) return `Now ${TAP().toLowerCase()} your last day (or the same day again for one day)`;
    return '';
  }

  function datesPanel() {
    const done = pickDone();
    return `${calHtml()}
      <button type="button" class="mh-plan-btn" id="mhPlanBtn" data-act="plan-dates"${done ? '' : ' disabled'}>${done ? `Plan ${h(rangeText(hs.pick.start, hs.pick.end))} →` : h(pickHint())}</button>`;
  }

  // "Popular" chips: the guide's famous titles that are playing now.
  function popular(city) {
    const t = todayISO();
    return guide(city).filter(g => g.familiar && !g.closed && g.status !== 'upcoming' && !(g.bookingUntil && g.bookingUntil < t) && (!g.kind || g.kind === 'musical')).slice(0, 6);
  }
  function showPanel() {
    const pop = popular(hs.city);
    return `<div class="mh-search mh-search-show" id="mhSearch" data-show-search data-pick="1" data-city="${hs.city}" data-placeholder="Type a show: Hamilton, Wicked, Les Mis…"></div>
      ${hs.show ? showCard() : pop.length ? `<div class="mh-popular"><span class="mh-lbl">Popular in ${cityName(hs.city)}</span><div class="mh-chips">${pop.map(g => `<button type="button" data-act="pick" data-id="${h(g.id)}" translate="no">${h(g.title)}</button>`).join('')}</div></div>` : ''}`;
  }

  // ---- a show's performances ("By show") ----
  // From the same live schedule the planner reads (/api/schedule), for the next 7 days, the coming
  // weekend or the visitor's own dates. Each performance has one ticket button through /go (London
  // Theatre Direct when it sells the show, otherwise SeatPlan for that date and time), and SeatPlan as
  // a small second link. subId "byshow-<show>" tells these clicks apart in the reports.
  const perfCache = {};
  function windowFor(range) {
    const t = todayISO();
    if (range === 'mine' && pickDone()) return { start: hs.pick.start, end: hs.pick.end > addDays(hs.pick.start, 20) ? addDays(hs.pick.start, 20) : hs.pick.end };
    if (range === 'weekend') {
      const wd = new Date(t + 'T12:00:00').getDay();
      if (wd === 0) return { start: t, end: t };
      const sat = addDays(t, 6 - wd);
      return { start: sat, end: addDays(sat, 1) };
    }
    return { start: t, end: addDays(t, 6) };
  }
  const CITY_TZ = { london: 'Europe/London', broadway: 'America/New_York' };
  function cityNow(city) {
    try {
      const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: CITY_TZ[city], year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value]));
      return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
    } catch { const d = new Date(); return { date: isoOf(d), time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }; }
  }
  function loadPerfs(city, id, w) {
    const k = `${city}|${w.start}|${w.end}`;
    if (perfCache[k]) return perfCache[k];
    perfCache[k] = { loading: true };
    fetch(`/api/schedule?city=${encodeURIComponent(city)}&start=${w.start}&end=${w.end}`).then(r => r.ok ? r.json() : Promise.reject(new Error(String(r.status)))).then(j => {
      if (!j || !j.schedule) throw new Error('no schedule');
      perfCache[k] = { data: j };
    }).catch(() => { perfCache[k] = { failed: true }; }).then(() => {
      if (hs.screen === 'welcome' && hs.tab === 'show' && hs.show) paintCard();
    });
    return perfCache[k];
  }
  const rtMinutes = rt => { const m = /(\d+)\s*h(?:\w*)?\s*(?:(\d+)\s*m)?|(\d+)\s*min/i.exec(String(rt || '')); return m ? (m[3] ? Number(m[3]) : Number(m[1]) * 60 + Number(m[2] || 0)) : 0; };
  const clockEnd = (t, mins) => { if (!mins) return ''; const [hh, mm] = t.split(':').map(Number); const x = (hh * 60 + mm + mins) % 1440; return clock12(`${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`); };
  function perfRows(city, g, data) {
    const now = cityNow(city);
    const meta = (data.shows || []).find(x => { const e = entryForName(city, x.name); return e && e.id === g.id; }) || null;
    const out = [];
    for (const [date, list] of Object.entries(data.schedule || {})) {
      for (const e of list || []) {
        if (!e || !/^\d\d:\d\d$/.test(e[1] || '')) continue;
        const x = entryForName(city, e[0]);
        if (!x || x.id !== g.id) continue;
        if (date < now.date || (date === now.date && e[1] <= now.time)) continue;
        out.push({ date, time: e[1], name: e[0], soldOut: !!(e[2] && e[2].soldOut) });
      }
    }
    out.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    const ltd = city === 'london' && !g.closed && /^https:\/\/www\.londontheatredirect\.com\/[a-z]+\/[a-z0-9-]+$/.test(String(g.ltd || '')) ? g.ltd : '';
    const sp = meta && /seatplan\.com\/(london|new-york)\/[^/?#]+/i.test(String(meta.ticketUrl || '')) ? meta.ticketUrl : '';
    return out.map(p => {
      // 20 Dec 2026: SeatPlan has no tickets for that date (window.mhSpSoldOut): the SeatPlan button says so,
      // in grey, and opens SeatPlan's show page, where the other dates are.
      const spSold = !!(sp && typeof window.mhSpSoldOut === 'function' && window.mhSpSoldOut(sp, p.date));
      const spUrl = sp && typeof spTracked === 'function' ? spTracked(spSold ? window.mhSpShowPage(sp) : typeof spPerformance === 'function' ? spPerformance(sp, p.date, p.time) : sp, g.title, 'byshow') : '';
      const ltdUrl = ltd && typeof window.mhLtdTracked === 'function' ? window.mhLtdTracked(ltd, g.title, 'byshow') : '';
      const spBtn = spUrl ? { url: spUrl, seller: 'seatplan', soldOut: spSold } : null;
      return { ...p, main: ltdUrl ? { url: ltdUrl, seller: 'ltd' } : spBtn, second: ltdUrl ? spBtn : null };
    });
  }
  const pageOf = (city, g) => `/${city === 'broadway' ? 'new-york' : 'london'}/${encodeURIComponent(g.id)}/`;
  function cardBody(g) {
    const city = hs.show.city;
    if (hs.range === 'mine' && (!pickDone() || hs.cardPicking)) {
      return `<div class="mh-card-dates"><h3 class="mh-card-q">When are you in ${cityName(city)}?</h3>${calHtml()}
        <button type="button" class="mh-plan-btn" id="mhShowDatesBtn" data-act="show-dates"${pickDone() ? '' : ' disabled'}>${pickDone() ? `Show ${h(rangeText(hs.pick.start, hs.pick.end))} →` : h(pickHint())}</button></div>`;
    }
    const w = windowFor(hs.range);
    const st = loadPerfs(city, g.id, w);
    if (st.loading) return '<p class="mh-perf-msg" role="status">Looking up the performances…</p>';
    const all = `<a href="${pageOf(city, g)}" target="_blank" rel="noopener" data-page="${h(g.title)}">every date and seller on its own page</a>`;
    if (st.failed) return `<p class="mh-perf-msg">The performances could not be loaded just now. See ${all}.</p>`;
    const rows = perfRows(city, g, st.data);
    const when = hs.range === 'mine' ? `on ${rangeText(w.start, w.end)}` : hs.range === 'weekend' ? 'this weekend' : 'in the next 7 days';
    if (!rows.length) return `<p class="mh-perf-msg">No performances of <b translate="no">${h(g.title)}</b> are listed ${when}. ${hs.range === 'next' ? '' : 'Try another choice above, or see '}${hs.range === 'next' ? 'See ' : ''}${all}.</p>`;
    const mins = rtMinutes(g.runtime);
    const list = rows.map(p => {
      const d = new Date(p.date + 'T12:00:00');
      const today = p.date === cityNow(city).date;
      const kind = p.time < '17:00' ? 'Matinee' : 'Evening';
      const end = clockEnd(p.time, mins);
      const btn = p.soldOut || !p.main
        ? `<a class="mh-perf-buy alt" href="${pageOf(city, g)}" target="_blank" rel="noopener" data-page="${h(g.title)}">${p.soldOut ? 'Sold out' : 'Times &amp; tickets'}</a>`
        : p.main.soldOut
        ? `<a class="mh-perf-buy sp-soldout" href="${h(p.main.url)}" target="_blank" rel="noopener sponsored" data-seller="seatplan" data-byshow="${h(g.title)}" title="SeatPlan has no tickets left for this date. Opens SeatPlan to see other dates.">Sold out on <span translate="no">SeatPlan</span> ↗</a>`
        : `<a class="mh-perf-buy" href="${h(p.main.url)}" target="_blank" rel="noopener sponsored" data-seller="${p.main.seller}" data-byshow="${h(g.title)}">Tickets ↗</a>`;
      return `<li class="mh-perf"><span class="mh-perf-day"><small>${today ? 'Today' : h(d.toLocaleDateString('en-GB', { weekday: 'short' }))}</small><b>${d.getDate()}</b></span>
        <span class="mh-perf-when"><b>${clock12(p.time)}</b><small>${kind}${end ? ` · ends about ${end}` : ''}</small>${p.second && !p.soldOut ? `<a class="mh-perf-alt" href="${h(p.second.url)}" target="_blank" rel="noopener sponsored" data-seller="seatplan" data-byshow="${h(g.title)}"${p.second.soldOut ? ' data-soldout="1"' : ''}>${p.second.soldOut ? 'sold out on <span translate="no">SeatPlan</span> · other dates' : 'or compare on <span translate="no">SeatPlan</span>'}</a>` : ''}</span>${btn}</li>`;
    }).join('');
    const sellers = rows.some(p => p.main && p.main.seller === 'ltd') ? '<span translate="no">London Theatre Direct</span>' : '<span translate="no">SeatPlan</span>';
    return `<ul class="mh-perfs">${list}</ul>
      <p class="mh-perf-note">Tickets opens ${sellers} for that performance, in a new tab. Check the date and time there before you pay. Or see ${all}.</p>`;
  }
  function showCard() {
    const g = byId(hs.show.city, hs.show.id);
    if (!g) return '';
    const aud = AUD_PILL[g.audience] || '';
    const mine = pickDone() ? `📅 ${rangeText(hs.pick.start, hs.pick.end)}` : '📅 My dates…';
    const f = (id, label) => `<button type="button" data-act="range" data-range="${id}" aria-pressed="${hs.range === id}">${label}</button>`;
    return `<section class="mh-showcard" id="mhShowCard" aria-labelledby="mhShowTitle" data-show="${h(g.title)}">
      <div class="mh-showcard-head"><div><h3 id="mhShowTitle" translate="no">${h(g.title)}</h3><div class="mh-showcard-meta"><span translate="no">${h(g.venue || '')}</span>${g.runtime ? ` · ${h(g.runtime)}` : ''}</div>${aud ? `<span class="mh-pill">${h(aud)}</span>` : ''}</div><button type="button" class="mh-x" data-act="show-clear" aria-label="Choose another show">✕</button></div>
      ${g.blurb ? `<p class="mh-showcard-blurb">${h(g.blurb)}</p>` : ''}
      <div class="mh-ranges" role="group" aria-label="Which performances">${f('next', 'Next 7 days')}${f('weekend', 'This weekend')}${f('mine', h(mine))}</div>
      <div id="mhPerfBody" aria-live="polite">${cardBody(g)}</div>
      <button type="button" class="mh-btn mh-addplan" data-act="addplan">＋ Add <span translate="no">${h(g.title)}</span> to a trip plan</button>
    </section>`;
  }
  document.addEventListener('mh-sp-availability', () => { try { paintCard(); } catch (e) {} });
  function paintCard() {
    const box = $id('mhPerfBody');
    const g = hs.show && byId(hs.show.city, hs.show.id);
    if (box && g) box.innerHTML = cardBody(g);
  }
  function pickShow(city, id) {
    const g = byId(city, id);
    if (!g) return;
    if (city !== hs.city) { hs.city = city; persist(); }
    hs.show = { city, id };
    hs.range = pickDone() ? 'mine' : 'next';
    hs.cardPicking = false;
    track('home_byshow', { show: g.title });
    renderWelcome();
    $id('mhShowCard')?.scrollIntoView({ block: 'nearest' });
    $id('mhShowTitle')?.setAttribute('tabindex', '-1');
    $id('mhShowTitle')?.focus({ preventScroll: true });
  }
  // The Plan button: the planner opens with the city and dates chosen here (date-calendar.js checks them).
  function planWithDates() {
    if (!pickDone()) return;
    track('home_dates');
    // The daily email's "chose dates" step used to be counted on the dates window's Continue button.
    track('dates_chosen');
    const city = hs.city;
    if (typeof window.mhStartPlan === 'function') window.mhStartPlan(city, hs.pick.start, hs.pick.end);
    location.hash = '#/plan';
  }

  function welcomeBackHtml(saved) {
    if (!saved) return '';
    const groups = savedPlanLines();
    const trip = savedTrip();
    const MAX = 4;
    const rows = groups.flatMap(g => g.shows.map(x => ({ ...x, city: g.city })));
    const booked = x => { try { const c = state.choices[x.city][x.d][x.slot]; return !!(c && (c.booked || c.bookingReference)); } catch { return false; } };
    const nBooked = rows.filter(booked).length;
    const head = trip ? `Your ${cityName(trip.city)} trip · ${h(rangeText(trip.start, trip.end))}` : `${saved} chosen performance${saved === 1 ? '' : 's'}`;
    return `<div class="mh-note mh-welcome"><div class="mh-welcome-text"><b>Welcome back.</b> ${head}. This browser has ${saved} chosen performance${saved === 1 ? '' : 's'} saved from a previous visit${rows.length ? `, ${nBooked} marked as booked` : ''}.
      ${rows.length ? `<ul class="mh-welcome-list">${rows.slice(0, MAX).map(x => `<li><span><b translate="no">${h(x.name)}</b> · ${h(dayLabel(x.d))}${x.time ? ' ' + h(x.time) : ''}</span>${booked(x) ? '<span class="mh-booked">✓ Booked</span>' : '<span class="mh-notbooked">not booked yet</span>'}</li>`).join('')}${rows.length > MAX ? `<li class="mh-resume-more">and ${rows.length - MAX} more</li>` : ''}</ul>` : ''}</div>
      <div class="mh-note-actions"><button type="button" class="mh-btn primary" data-act="know">Continue your plan</button><button type="button" class="mh-btn" data-act="startover">Start a new plan</button></div></div>`;
  }

  // Arrived from a show page's "plan a trip around <show>" link: say that the show is remembered.
  function linkShowNote() {
    const g = hs.linkShow && hs.linkShow.city === hs.city && (hs.short[hs.city] || []).includes(hs.linkShow.id) && byId(hs.city, hs.linkShow.id);
    return g ? `<div class="mh-note mh-green mh-linkshow"><div><b translate="no">♥ ${h(g.title)}</b> is on your shortlist. Pick your dates to see which days it’s playing.</div></div>` : '';
  }

  // New Year's Eve / New Year's Day links until those days are over in each city, then "ending soon" and
  // "coming soon" in their place (30 Dec 2026). patch-show-helper.mjs writes both sets into #mh-browse, the
  // line in the planner's intro; the opening screen's "Or explore first" row gets the chosen city's two.
  function soonLinks(city) {
    const today = cityNow(city).date;
    const line = [...document.querySelectorAll(`#mh-browse [data-city="${city}"]`)];
    line.filter(x => x.dataset.until).forEach(x => { x.hidden = x.dataset.until < today; });
    const over = !line.some(x => x.dataset.until && !x.hidden);
    line.filter(x => 'soon' in x.dataset).forEach(x => { x.hidden = !over; });
    if (!over) return '';
    const at = city === 'london' ? '/london' : '/new-york';
    return `<a href="${at}/closing-soon/">Ending soon in ${cityName(city)}</a> <a href="${at}/coming-soon/">Coming soon to ${cityName(city)}</a> `;
  }

  function renderWelcome() {
    const soon = CITIES.map(soonLinks)[CITIES.indexOf(hs.city)];
    const saved = savedShowCount();
    const shortN = (hs.short[hs.city] || []).length;
    const typed = hs.show ? '' : ($id('mhSearch')?.querySelector('input')?.value || '');
    const tab = (id, label, sub) => `<button type="button" role="tab" id="mhTab${id === 'dates' ? 'Dates' : 'Show'}" data-act="tab" data-tab="${id}" aria-selected="${hs.tab === id}" aria-controls="mhPanel" tabindex="${hs.tab === id ? 0 : -1}"><b>${label}</b><small>${sub}</small></button>`;
    const notes = welcomeBackHtml(saved) + linkShowNote();
    // "City at dusk" (29 Dec 2026): the chosen city's skyline with the title on it (home-sky.js). The city
    // cards overlap the picture, unless a note (Welcome back, a show from a link) stands between them.
    body.innerHTML = `<div class="mh-hero" data-sky="${hs.city}">${homeSky(hs.city)}
      <div class="mh-hero-in"><p class="mh-hero-brand">Musical Trip Planner</p><h1 id="mhTitle" class="mh-h1" tabindex="-1">Plan the shows for your trip</h1></div></div>
    <div class="mh-wrap mh-home${notes ? '' : ' mh-lift'}">
      ${notes}
      <div class="mh-where"><h2 class="mh-q" id="mhCityQ">Where are you going?</h2>
      <div class="mh-cities" role="group" aria-labelledby="mhCityQ">
        ${CITIES.map(c => `<button type="button" class="mh-city" data-act="city" data-city="${c}" aria-pressed="${hs.city === c}" aria-label="${c === 'london' ? 'London · West End' : 'New York · Broadway'}"><span><b>${c === 'london' ? 'London' : 'New York'}</b><small>${c === 'london' ? 'West End' : 'Broadway'}</small></span><span class="mh-tick" aria-hidden="true">✓</span></button>`).join('')}
      </div></div>
      <div class="mh-paths">
        <div class="mh-tabs" role="tablist" aria-label="How do you want to start?">${tab('dates', 'By my dates', 'See what’s on each day')}${tab('show', 'By show', 'I know what I want')}</div>
        <div class="mh-panel" id="mhPanel" role="tabpanel" aria-labelledby="${hs.tab === 'dates' ? 'mhTabDates' : 'mhTabShow'}">${hs.tab === 'dates' ? datesPanel() : showPanel()}</div>
      </div>
      <p class="mh-help">Not sure what to see? <button type="button" class="mh-linkbtn" data-act="help">Help me choose</button> <span>(3 quick questions)</span></p>
      ${shortN ? `<div class="mh-note mh-green mh-shortnote"><div>You have a shortlist of <b>${shortN} ${cityName(hs.city)} show${shortN === 1 ? '' : 's'}</b> from the helper.</div><button type="button" class="mh-btn" data-act="showresults">See my shortlist</button></div>` : ''}
      <section class="mh-today" id="mhToday" aria-label="On today" hidden></section>
      <h2 class="mh-q" id="mhKindsQ">What would you like to see?</h2>
      <div class="mh-kinds" role="group" aria-labelledby="mhKindsQ">
        ${kindsFor(hs.city).map(([id, label]) => `<label class="mh-kind${id === 'musical' ? ' mh-kind-fixed' : ''}"><input type="checkbox" data-act="kind" data-kind="${id}" ${hs.kinds.includes(id) ? 'checked' : ''} ${id === 'musical' ? 'disabled' : ''}> ${label}</label>`).join('')}
      </div>
      <p class="small mh-kinds-note">Musicals are always included. Tick the others to see them in the planner too — ${hs.city === 'broadway' ? 'Off-Broadway musicals such as Little Shop of Horrors, ' : ''}Harry Potter and the Cursed Child, Stranger Things, ABBA Voyage, ${hs.city === 'broadway' ? 'the Rockettes and every concert and show at Radio City Music Hall' : 'concerts at London theatres and halls'}, and more.</p>
      <nav class="mh-browse" aria-label="Browse"><span>Or explore first:</span> <a href="/london/">West End musicals</a> <a href="/new-york/">Broadway musicals</a> ${soon}<a href="/guides/">Theatre trip guides</a></nav>
    </div>`;
    // "Find a show by name" (static/show-search.js). The screen is redrawn when a city or a kind is
    // tapped, so what was typed is carried over. If that script has not loaded yet, it fills the box itself.
    paintToday();
    loadToday(hs.city);
    const box = $id('mhSearch');
    if (box) {
      window.mtpShowSearch?.mount(box);
      const field = box.querySelector('input');
      if (field && typed) field.value = typed;
      if (field && hs.show) { const g = byId(hs.show.city, hs.show.id); if (g) field.value = g.title; }
    }
  }

  // ---- "You already have a plan" (11 Dec 2026, Yuval: "if you have a plan, when you come in the app it will ask you
  // before you get to the main screen ... do you want that plan or a new one") ----
  // Shown once per visit (a new tab or a reopened app, not a reload), before the opening screen, when this browser
  // has chosen performances saved. Past performances were already removed (index.html), so what is listed is
  // still to come. Continue goes where the visit would have gone (the planner with the trip, or "Book your tickets"
  // straight after leaving for a ticket site); a new plan asks first, then clears, then shows the opening screen.
  const RESUME_SEEN = 'mtpVisitStarted';
  // The planner's sessions, morning to late (MH_SESSIONS, added by patch-calendar-planner.mjs).
  const SESSIONS = typeof MH_SESSIONS !== 'undefined' ? MH_SESSIONS : 'matinee evening'.split(' ');
  function savedPlanLines() {
    const out = [];
    try {
      for (const c of CITIES) {
        const all = (state.choices && state.choices[c]) || {};
        const shows = [];
        for (const d of Object.keys(all).sort()) {
          for (const slot of SESSIONS) {
            const v = all[d] && all[d][slot];
            if (v && v.name) shows.push({ d, slot, name: v.name, time: v.time || '' });
          }
        }
        if (shows.length) out.push({ city: c, shows });
      }
    } catch {}
    return out;
  }
  function savedTrip() {
    try {
      const t = JSON.parse(localStorage.getItem('musicalPlannerTrip') || 'null');
      return t && CITIES.includes(t.city) && /^\d{4}-\d{2}-\d{2}$/.test(t.start || '') && /^\d{4}-\d{2}-\d{2}$/.test(t.end || '') ? t : null;
    } catch { return null; }
  }
  const dayLabel = iso => { try { return new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); } catch { return iso; } };
  function renderResume(confirming) {
    const groups = savedPlanLines();
    const trip = savedTrip();
    const total = groups.reduce((n, g) => n + g.shows.length, 0);
    const MAX = 6;
    const plan = groups.map(g => {
      const range = trip && trip.city === g.city ? ` · ${fmtDate(trip.start)}${trip.end !== trip.start ? ' – ' + fmtDate(trip.end) : ''}` : '';
      const rows = g.shows.slice(0, MAX).map(x => `<li><span class="mh-resume-when">${h(dayLabel(x.d))}${x.time ? ' · ' + h(x.time) : ''}</span> <b translate="no">${h(x.name)}</b></li>`).join('');
      const more = g.shows.length > MAX ? `<li class="mh-resume-more">and ${g.shows.length - MAX} more</li>` : '';
      return `<div class="mh-resume-city"><div class="mh-resume-head"><b>${g.city === 'london' ? 'London · West End' : 'New York · Broadway'}</b>${h(range)}</div><ul>${rows}${more}</ul></div>`;
    }).join('');
    const actions = confirming
      ? `<div class="mh-note mh-resume-confirm"><div><b>Start a new plan?</b> This removes the shows saved in this browser. Tickets you've already bought are with the ticket seller, so your tickets are not affected.</div><div class="mh-note-actions"><button type="button" class="mh-btn primary" data-act="resume-new-yes">Yes, start over</button><button type="button" class="mh-btn" data-act="resume-new-no">Keep my plan</button></div></div>`
      : `<div class="mh-resume-actions"><button type="button" class="mh-btn primary" data-act="resume-go">Continue my plan</button><button type="button" class="mh-btn" data-act="resume-new">Start a new plan</button></div>`;
    body.innerHTML = `<div class="mh-wrap mh-narrow mh-resume">
      <div class="mh-center"><h1 id="mhTitle" class="mh-h1" tabindex="-1">You already have a plan</h1><p class="mh-sub">This browser saved ${total} chosen performance${total === 1 ? '' : 's'} from your last visit. Would you like to continue that plan, or start a new one?</p></div>
      <div class="mh-resume-plan">${plan}</div>
      ${actions}
    </div>`;
  }

  function renderQuiz() {
    const q = QUESTIONS[hs.step];
    const picked = q.multi ? vibesOf(hs.ans) : [hs.ans[q.key]];
    const pct = Math.round(((hs.step + 1) / QUESTIONS.length) * 100);
    const last = hs.step === QUESTIONS.length - 1;
    const hint = last ? 'Tap an answer to see your shows' : 'Tap an answer to go to the next question';
    body.innerHTML = `<div class="mh-wrap mh-narrow">
      <div class="mh-progress"><div class="mh-progress-row"><span>Question ${hs.step + 1} of ${QUESTIONS.length}</span><span>${cityName(hs.city)}</span></div><div class="mh-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div></div>
      <div><h2 id="mhTitle" class="mh-h2" tabindex="-1">${h(q.q)}</h2>${q.multi ? '<p class="mh-sub">Pick one or two. A second pick moves on by itself.</p>' : ''}</div>
      <div class="mh-options">${q.opts.map(o => `<button type="button" class="mh-option" data-act="answer" data-val="${o[0]}" aria-pressed="${picked.includes(o[0])}"><b>${h(o[1])}</b><span>${h(o[2])}</span></button>`).join('')}</div>
      ${q.multi ? `<div class="mh-next-bar${picked.length ? ' ready' : ''}"><button type="button" class="mh-btn primary mh-next" data-act="next"${picked.length ? '' : ' disabled'}>Next →</button><span class="small" aria-live="polite">${picked.length ? `${h(picked.map(v => VIBE_PILL[v]).join(' + '))} chosen` : 'Tap one or two moods'}</span></div>` : ''}
      <div class="mh-row"><button type="button" class="mh-btn" data-act="back">← Back</button>${q.multi ? '' : `<p class="small">${hint}</p>`}</div>
    </div>`;
  }

  // ---------- prices and the way to the tickets, on each suggested show (3 Dec 2026) ----------
  // Tickets are sold on the show's own page (times, Ticketmaster and SeatPlan buttons), so each card
  // links there. The price is the lowest "from" price the planner has seen: on the trip's dates when
  // they are loaded, otherwise this week's (/api/pages?type=prices). Its source is named, as on the
  // show pages: it is usually neither seller's own price. No price is shown when none is known.
  const PRICE_SRC = { london: 'London Box Office', broadway: 'Broadway.com' };
  const PRICE_OK = /^[£$]\d+(\.\d{1,2})?$/;
  const weekPrices = {};
  function loadPrices(city) {
    if (city in weekPrices) return;
    weekPrices[city] = null;
    fetch(`/api/pages?type=prices&city=${city}`).then(r => (r.ok ? r.json() : null)).then(j => {
      const p = j && j.prices && typeof j.prices === 'object' ? j.prices : {};
      weekPrices[city] = Object.fromEntries(Object.entries(p).filter(([, v]) => typeof v === 'string' && PRICE_OK.test(v)));
      if (hs.screen === 'results' && hs.city === city && Object.keys(weekPrices[city]).length) renderResults();
    }).catch(() => { weekPrices[city] = {}; });
  }
  // ---- "On today" on the opening screen (4 Dec 2026) ----
  // Half of all page views land here and few visitors went on to choose dates, so the screen shows
  // something useful straight away: the shows still to start today in the chosen city, each linking
  // to its own page (times and ticket buttons). From /api/pages?type=today (the stored schedule);
  // when that has nothing, the block stays hidden.
  const todayData = {};
  const clock12 = t => { const [hh, mm] = t.split(':').map(Number); return `${hh % 12 || 12}${mm ? ':' + String(mm).padStart(2, '0') : ''}${hh < 12 ? 'am' : 'pm'}`; };
  function loadToday(city) {
    if (city in todayData) return;
    todayData[city] = null;
    fetch(`/api/pages?type=today&city=${city}`).then(r => (r.ok ? r.json() : null)).then(j => {
      const shows = todayRows(j, 4);
      todayData[city] = { total: Math.max(Number(j && j.total) || 0, shows.length), shows };
      if (hs.screen === 'welcome' && hs.city === city) paintToday();
    }).catch(() => { todayData[city] = { total: 0, shows: [] }; });
  }
  const todayRows = (j, max) => (j && Array.isArray(j.shows) ? j.shows : []).filter(s => s && typeof s.id === 'string' && /^[a-z0-9-]+$/.test(s.id) && typeof s.title === 'string' && s.title && /^\d\d:\d\d$/.test(s.time || '')).slice(0, max);
  // The "show all" button: the rest of today's shows open in place, under the first four.
  function loadAllToday(city) {
    const t = todayData[city];
    if (!t || t.all || t.loading) return;
    t.loading = true; paintToday();
    fetch(`/api/pages?type=today&city=${city}&all=1`).then(r => (r.ok ? r.json() : null)).then(j => {
      const shows = todayRows(j, 80);
      if (shows.length > t.shows.length) { t.shows = shows; t.total = shows.length; t.all = true; } else t.failed = true;
    }).catch(() => { t.failed = true; }).then(() => { t.loading = false; if (hs.screen === 'welcome' && hs.city === city) paintToday(); });
  }
  function paintToday() {
    const box = $id('mhToday');
    if (!box) return;
    const t = todayData[hs.city];
    if (!t || !t.shows.length) { box.hidden = true; box.innerHTML = ''; return; }
    const london = hs.city === 'london';
    box.innerHTML = `<h2 class="mh-today-h">Still to play today ${london ? 'in the West End' : 'on Broadway'}</h2>
      <ul class="mh-today-list">${t.shows.map(s => `<li><a href="${showPage(hs.city, s)}" target="_blank" rel="noopener" data-today="${h(s.title)}"><span class="mh-today-time">${clock12(s.time)}</span><span class="mh-today-title">${h(s.title)}</span>${PRICE_OK.test(s.from || '') ? `<span class="mh-today-from">from ${h(s.from)}</span>` : '<span class="mh-today-from mh-today-noprice">See prices</span>'}<span class="mh-today-go">Times &amp; tickets →</span></a></li>`).join('')}</ul>
      ${t.total > t.shows.length && !t.failed ? `<button type="button" class="mh-today-all" data-today-all${t.loading ? ' disabled' : ''}>${t.loading ? 'Loading today’s shows…' : `${t.total - t.shows.length} more shows play today. Press here to see them all ▾`}</button>` : ''}
      <p class="mh-today-more">${t.all ? `All ${t.shows.length} shows still to start today are listed. ` : ''}<a href="/${london ? 'london' : 'new-york'}/">See every ${london ? 'West End' : 'Broadway'} show →</a></p>`;
    box.hidden = false;
  }
  function tripPrices(city) {
    try {
      if (!state.start || !state.end) return null;
      const low = {};
      for (const [date, list] of Object.entries(state.data?.[city]?.schedule || {})) {
        if (date < state.start || date > state.end) continue;
        for (const e of list || []) {
          const m = e && e[2];
          if (!m || !m.from || m.soldOut || !PRICE_OK.test(m.from)) continue;
          const g = entryForName(city, e[0]);
          if (!g) continue;
          const n = Number(m.from.slice(1));
          if (!low[g.id] || n < low[g.id].n) low[g.id] = { n, from: m.from };
        }
      }
      return low;
    } catch { return null; }
  }
  const showPage = (city, g) => `/${city === 'broadway' ? 'new-york' : 'london'}/${encodeURIComponent(g.id)}/`;

  function renderResults() {
    const trip = tripPrices(hs.city) || {}, week = weekPrices[hs.city] || {};
    const { items, live, more, exact } = rank(hs.city);
    const basis = [WHO_LBL[hs.ans.who], vibesOf(hs.ans).map(v => VIBE_WHY[v]).join(' + '), KNOWN_LBL[hs.ans.known]].filter(Boolean).join(' · ');
    const planning = (() => { try { return !!(state.start && state.end); } catch { return false; } })();
    const hearted = items.filter(x => hs.hearts.has(x.g.id)).length;
    const planN = hearted || items.length;
    const autoKinds = kindsFromAnswers(hs.ans).filter(k => !hs.kinds.includes(k)).map(k => KINDS.find(([id]) => id === k)[1]);
    const scope = live ? `Only shows playing between ${h(fmtDate(state.start))} and ${h(fmtDate(state.end))} are included.` : 'Pick your dates next and the planner will show which days each one is playing.';
    body.innerHTML = `<div class="mh-wrap">
      <div class="mh-row"><div><h2 id="mhTitle" class="mh-h2" tabindex="-1">Your shortlist for ${cityName(hs.city)}</h2><p class="mh-sub">Based on: ${h(basis)}. Tap <b>Keep</b> on the ones you like, or carry on with all of them.</p></div><button type="button" class="mh-btn" data-act="retake">Change answers</button></div>
      ${items.length && !exact ? `<div class="mh-note mh-close-note" id="mhNoExact"><div><b>No musical ${live ? 'on your dates ' : ''}matches all of that.</b> Here are the closest ones. Try another mood with <b>Change answers</b>.</div></div>` : ''}
      ${items.length ? `<div class="mh-grid">${items.map((x, i) => {
        const g = x.g;
        const head = x.close && exact && !items[i - 1]?.close ? `<h3 class="mh-close-h">Close, but not an exact match</h3>` : '';
        const on = hs.hearts.has(g.id);
        const pills = [AUD_PILL[g.audience], ...(g.vibes || []).map(v => VIBE_PILL[v]), g.runtime].filter(Boolean);
        const meta = g.limitedRun && g.dates ? `<div class="mh-meta">Limited run · ${h(g.dates)}</div>` : '';
        return `${head}<article class="mh-show${on ? ' on' : ''}${x.close ? ' mh-close' : ''}"><div class="mh-show-head"><div><div class="mh-show-title">${h(g.title)}</div><div class="mh-show-venue">${h(g.venue)}</div></div><button type="button" class="mh-heart" data-act="heart" data-id="${h(g.id)}" aria-pressed="${on}" aria-label="${on ? 'Remove' : 'Keep'} ${h(g.title)} ${on ? 'from' : 'on'} your shortlist">${heart(on)}<span>${on ? 'Keeping' : 'Keep'}</span></button></div>
          <div class="mh-pills">${pills.map(p => `<span class="pill">${h(p)}</span>`).join('')}</div>
          <p class="mh-blurb">${h(g.blurb)}</p>
          <div class="mh-why"><b>Why it fits:</b> ${h(whyLine(x, hs.city))}.</div>${meta}
          <div class="mh-tix-row">${trip[g.id] || week[g.id] ? `<div class="mh-price"><b>Tickets from ${h(trip[g.id] ? trip[g.id].from : week[g.id])}</b><small>on one ticket site ${trip[g.id] ? 'for your dates' : 'this week'}; others can be lower or higher</small></div>` : ''}<a class="mh-tix" href="${showPage(hs.city, g)}" target="_blank" rel="noopener" data-tix="${h(g.title)}">Times &amp; tickets →</a></div>
          <a class="mh-listen" href="https://open.spotify.com/search/${encodeURIComponent(g.listen || g.title)}" target="_blank" rel="noopener">Listen to the cast recording ↗</a></article>`;
      }).join('')}</div>${more ? `<p class="mh-more-row"><button type="button" class="mh-btn" data-act="more">Show ${more} more ${more === 1 ? 'match' : 'matches'}</button></p>` : ''}` : `<div class="mh-empty">No shows in our guide match these dates yet. Try the planner directly, it lists everything that is playing.</div>`}
      <p class="small">The helper suggests musicals only; plays and other shows you ticked are waiting in the planner. ${autoKinds.length ? `<span id="mhAutoKinds">From your answers, ${h(autoKinds.join(' and '))} will also be ticked in your planner; you can untick ${autoKinds.length === 1 ? 'it' : 'them'} there.</span> ` : ''}${scope} Descriptions are our own short summaries; check each show’s age guidance before booking.</p>
      <div class="mh-footer"><div><b>${hearted ? `Keeping ${hearted} of ${items.length}` : 'None picked yet'}</b> <span class="small">${hearted ? '· only these are marked ♥ in the planner' : `· all ${items.length} will be marked ♥ in the planner`}</span></div><button type="button" class="mh-btn primary" data-act="plan"${items.length ? '' : ' disabled'}>${planning ? `See ${planN === 1 ? 'it' : 'them'} in the planner →` : 'Choose my dates →'}</button></div>
    </div>`;
  }

  function show(screen) {
    hs.screen = screen;
    overlay.dataset.screen = screen;
    overlay.classList.remove('hidden');
    document.body.classList.add('mh-open');
    if (screen !== 'welcome' && screen !== 'resume') loadPrices(hs.city);
    if (screen === 'welcome') renderWelcome();
    else if (screen === 'resume') renderResume(false);
    else if (screen === 'quiz') renderQuiz();
    else renderResults();
    focusTitle();
  }
  function hideOverlay() {
    hs.screen = '';
    overlay.classList.add('hidden');
    document.body.classList.remove('mh-open');
  }

  // ---------- going to the planner ----------
  function setPlannerCity(city) {
    const sel = $id('startCity');
    if (sel) sel.value = city;
  }
  function updateDateNote() {
    const modal = document.querySelector('#dateOverlay .modal');
    if (!modal) return;
    let note = $id('mhDateNote');
    const sel = $id('startCity');
    const city = sel && CITIES.includes(sel.value) ? sel.value : hs.city;
    const titles = (hs.short[city] || []).map(id => byId(city, id)?.title).filter(Boolean);
    if (!titles.length) { if (note) note.remove(); return; }
    if (!note) {
      note = document.createElement('div');
      note.id = 'mhDateNote';
      note.className = 'mh-note mh-green';
      const h2 = modal.querySelector('h2');
      h2 ? h2.after(note) : modal.prepend(note);
    }
    note.innerHTML = `<div><b>Your shortlist:</b> ${titles.map(h).join(', ')}. Pick your dates and we’ll show which days they’re playing.</div>`;
  }
  function goPlanner(city) {
    if (location.hash !== '#/plan') location.hash = '#/plan';
    else hideOverlay();
    const planning = !!(state.start && state.end);
    if (planning) {
      if (state.city !== city) { const b = $id(city === 'london' ? 'londonBtn' : 'broadwayBtn'); if (b) b.click(); }
      else refreshPlanner();
    } else {
      setPlannerCity(city);
      updateDateNote();
      $id('dateOverlay')?.classList.remove('hidden');
    }
  }

  // ---------- starting over ----------
  // 17 Dec 2026, Yuval: "when you are at a place in the app that you ask to start over the user should get
  // to the home screen with no dates selected". Every "start over" comes here: "Start a new plan" (the
  // welcome card and "You already have a plan"), the planner's "Start over" (⋯ menu) and "Start fresh"
  // in the trip dates window. It clears what this browser saved (chosen shows, unticked shows, the trip
  // and its dates, the helper's shortlist, gift mode), closes every window and shows the opening screen on
  // "By my dates" with no day chosen. Tickets bought on a seller's site are not affected.
  function startOver() {
    try { if (typeof clearAllSelections === 'function') clearAllSelections(); } catch {}
    try { if (typeof window.mhForgetTrip === 'function') window.mhForgetTrip(); } catch {}
    try { localStorage.removeItem('musicalPlannerTrip'); sessionStorage.removeItem('mtpGiftMode'); } catch {}
    hs.short = { london: [], broadway: [] }; hs.hearts = new Set(); hs.seed = newSeed(); persist();
    hs.pick = { start: '', end: '' }; hs.show = null; hs.range = 'next'; hs.tab = 'dates'; hs.cardPicking = false;
    hs.month = todayISO().slice(0, 7);
    document.querySelectorAll('.overlay:not(.hidden)').forEach(o => { if (o !== overlay) o.classList.add('hidden'); });
    try { if (typeof setStatus === 'function') setStatus(''); } catch {}
    track('start_over');
    if (location.hash !== '#/start') location.hash = '#/start';
    else show('welcome');
  }
  window.mhStartOver = startOver;
  // The planner's "Clear all selections" becomes "Start over" and does the same.
  (function plannerStartOver() {
    const btn = $id('clearAllBtnTop'), yes = $id('clearYes'), box = $id('clearOverlay');
    if (!btn || !yes || !box) return;
    btn.textContent = 'Start over';
    const title = box.querySelector('h2');
    if (title) title.textContent = 'Start over?';
    const note = box.querySelector('p.small');
    if (note) note.textContent = 'This removes your trip dates, every chosen performance and every unticked show, and takes you back to the start screen to begin again. Tickets you\'ve already bought stay with the ticket seller and are not affected.';
    yes.textContent = 'Yes, start over';
    yes.onclick = () => startOver();
  })();

  // ---------- events ----------
  let advanceTimer = null;
  function advance() {
    if (hs.step < QUESTIONS.length - 1) { hs.step++; track(`helper_q${hs.step + 1}`); renderQuiz(); focusTitle(); }
    else { hs.hearts = new Set(hs.short[hs.city]); hs.more = false; track('helper_results'); location.hash = '#/helper/results'; }
  }
  overlay.addEventListener('click', e => {
    const tix = e.target.closest('a[data-tix]');
    if (tix) { track('helper_tickets', { show: tix.dataset.tix }); return; }
    const today = e.target.closest('a[data-today]');
    if (today) { track('home_today', { show: today.dataset.today }); return; }
    if (e.target.closest('[data-today-all]')) { track('home_today_more'); loadAllToday(hs.city); return; }
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const act = b.dataset.act;
    if (act === 'kind') {
      const id = b.dataset.kind;
      if (id === 'musical') { b.checked = true; return; }
      hs.kinds = b.checked ? [...new Set([...hs.kinds, id])] : hs.kinds.filter(k => k !== id);
      persist();
      document.dispatchEvent(new CustomEvent('mh-kinds-change'));
      try { if (typeof refreshPlanner === 'function' && state.start && state.end) refreshPlanner(); } catch {}
      return;
    }
    if (act === 'city') {
      if (hs.city !== b.dataset.city) { hs.city = b.dataset.city; if (hs.show && hs.show.city !== hs.city) hs.show = null; }
      persist(); renderWelcome(); overlay.querySelector(`[data-city="${hs.city}"]`)?.focus();
    }
    // The opening screen's two ways in (start screen "D", 15 Dec 2026).
    else if (act === 'tab') {
      if (hs.tab !== b.dataset.tab) { hs.tab = b.dataset.tab; if (hs.tab === 'show') track('home_tab_show'); renderWelcome(); }
      $id(hs.tab === 'dates' ? 'mhTabDates' : 'mhTabShow')?.focus();
      if (hs.tab === 'show' && !hs.show && !tabByKey) $id('mhSearch')?.querySelector('input')?.focus({ preventScroll: true });
    }
    else if (act === 'month') {
      const [y, m] = hs.month.split('-').map(Number);
      const d = new Date(y, m - 1 + Number(b.dataset.step), 1, 12);
      hs.month = isoOf(d).slice(0, 7);
      renderWelcome();
      $id(b.id)?.focus();
    }
    else if (act === 'day') {
      const date = b.dataset.date, p = hs.pick;
      if (!p.start || p.end) hs.pick = { start: date, end: '' };
      else if (date < p.start) hs.pick = { start: date, end: p.start };
      else hs.pick = { start: p.start, end: date };
      if (hs.show && hs.range === 'mine' && hs.cardPicking) { paintCard(); $id('mhPerfBody')?.querySelector(`[data-date="${date}"]`)?.focus(); return; }
      renderWelcome();
      overlay.querySelector(`.mh-day[data-date="${date}"]`)?.focus();
    }
    else if (act === 'plan-dates') planWithDates();
    else if (act === 'pick') pickShow(hs.city, b.dataset.id);
    else if (act === 'show-clear') { hs.show = null; hs.cardPicking = false; renderWelcome(); $id('mhSearch')?.querySelector('input')?.focus(); }
    else if (act === 'range') {
      hs.range = b.dataset.range;
      // "My dates" when dates are already chosen: a second press lets the visitor change them.
      if (hs.range === 'mine' && b.getAttribute('aria-pressed') === 'true' && pickDone()) hs.pick = { start: '', end: '' };
      if (hs.range === 'mine' && !pickDone()) { hs.month = (hs.pick.start || todayISO()).slice(0, 7); hs.cardPicking = true; }
      else hs.cardPicking = false;
      renderWelcome();
      overlay.querySelector(`[data-act="range"][data-range="${hs.range}"]`)?.focus();
    }
    else if (act === 'show-dates') { if (pickDone()) { hs.cardPicking = false; renderWelcome(); overlay.querySelector('[data-act="range"][data-range="mine"]')?.focus(); } }
    // "Add to a trip plan": the show goes on the planner's shortlist (♥, first in each list). With dates
    // chosen the planner opens on them; without, the "By my dates" tab asks for them.
    else if (act === 'addplan') {
      const g = hs.show && byId(hs.show.city, hs.show.id);
      if (!g) return;
      if (!hs.short[hs.city].includes(g.id)) hs.short[hs.city].push(g.id);
      persist();
      if (pickDone()) planWithDates();
      else { hs.tab = 'dates'; renderWelcome(); $id('mhCal')?.scrollIntoView({ block: 'nearest' }); $id('mhTabDates')?.focus({ preventScroll: true }); }
    }
    // With no trip open yet, the saved one is reopened on its own dates (25 Dec 2026), not asked for again.
    else if (act === 'know') {
      const go = window.mhContinueSavedPlan;
      if (!(state.start && state.end) && typeof go === 'function') go(() => goPlanner(hs.city)); else goPlanner(hs.city);
    }
    // "Start a new plan" (28 Nov 2026): asks first, then clears what this browser saved: chosen shows,
    // the remembered trip, the helper's shortlist and gift mode. Tickets bought elsewhere are untouched.
    else if (act === 'startover') {
      const note = b.closest('.mh-note');
      if (note) note.innerHTML = `<div><b>Start a new plan?</b> This removes the shows saved in this browser. Tickets you've already bought are with the ticket seller, so your tickets are not affected.</div><div class="mh-note-actions"><button type="button" class="mh-btn primary" data-act="startover-yes">Yes, start over</button><button type="button" class="mh-btn" data-act="startover-no">Keep my plan</button></div>`;
    }
    else if (act === 'startover-no') renderWelcome();
    else if (act === 'startover-yes') startOver();
    else if (act === 'help') { hs.step = 0; location.hash = '#/helper'; }
    // The "You already have a plan" screen (11 Dec 2026).
    else if (act === 'resume-go') {
      const go = window.mhContinueSavedPlan;
      if (typeof go === 'function') go(() => goPlanner(state.city)); else goPlanner(state.city);
    }
    else if (act === 'resume-new') { renderResume(true); overlay.querySelector('[data-act="resume-new-yes"]')?.focus(); }
    else if (act === 'resume-new-no') { renderResume(false); overlay.querySelector('[data-act="resume-go"]')?.focus(); }
    else if (act === 'resume-new-yes') startOver();
    else if (act === 'showresults') { hs.hearts = new Set(hs.short[hs.city]); location.hash = hs.ans.vibe ? '#/helper/results' : '#/helper'; }
    else if (act === 'answer') {
      const q = QUESTIONS[hs.step];
      if (q.multi) {
        // Tap to switch a mood on or off; a third choice replaces the earliest one. Next moves on.
        // 14 Dec 2026: on a phone the Next button was below the screen, and the first question moves on
        // with a tap, so a tap here seemed to do nothing. Now Next stays in view, and a second mood moves on.
        let v = vibesOf(hs.ans);
        const adding = !v.includes(b.dataset.val);
        v = adding ? [...v, b.dataset.val].slice(-q.multi) : v.filter(x => x !== b.dataset.val);
        if (v.length) hs.ans[q.key] = v; else delete hs.ans[q.key];
        persist();
        renderQuiz();
        overlay.querySelector(`.mh-option[data-val="${b.dataset.val}"]`)?.focus();
        clearTimeout(advanceTimer);
        if (adding && v.length === q.multi) advanceTimer = setTimeout(advance, 450);
        return;
      }
      hs.ans[q.key] = b.dataset.val;
      persist();
      overlay.querySelectorAll('.mh-option').forEach(o => o.setAttribute('aria-pressed', String(o === b)));
      clearTimeout(advanceTimer);
      advanceTimer = setTimeout(advance, 260);
    }
    else if (act === 'next') { clearTimeout(advanceTimer); advance(); }
    else if (act === 'back') {
      clearTimeout(advanceTimer);
      if (hs.step > 0) { hs.step--; renderQuiz(); focusTitle(); }
      else location.hash = '#/start';
    }
    else if (act === 'retake') { hs.step = 0; hs.more = false; location.hash = '#/helper'; }
    else if (act === 'more') { hs.more = true; renderResults(); overlay.querySelectorAll('.mh-grid .mh-heart')[SHOW_FIRST]?.focus(); }
    else if (act === 'heart') {
      const id = b.dataset.id;
      hs.hearts.has(id) ? hs.hearts.delete(id) : hs.hearts.add(id);
      renderResults();
      overlay.querySelector(`[data-act="heart"][data-id="${CSS.escape(id)}"]`)?.focus();
    }
    else if (act === 'plan') {
      const { items } = rank(hs.city);
      const hearted = items.filter(x => hs.hearts.has(x.g.id)).map(x => x.g.id);
      hs.short[hs.city] = hearted.length ? hearted : items.map(x => x.g.id);
      hs.kinds = [...new Set([...hs.kinds, ...kindsFromAnswers(hs.ans)])];
      persist();
      document.dispatchEvent(new CustomEvent('mh-kinds-change'));
      track('helper_plan');
      goPlanner(hs.city);
    }
  });
  // A show chosen in the "By show" search box (static/show-search.js, data-pick="1").
  overlay.addEventListener('mtp-show-pick', e => { const d = e.detail || {}; if (CITIES.includes(d.city)) pickShow(d.city, d.id); });
  overlay.addEventListener('keydown', e => {
    // Arrow keys move between the two tabs.
    const t = e.target.closest && e.target.closest('[role="tab"]');
    if (t && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); tabByKey = true; overlay.querySelector(`[role="tab"]:not([data-tab="${t.dataset.tab}"])`)?.click(); tabByKey = false; return; }
    if (e.key === 'Escape' && hs.screen && hs.screen !== 'welcome' && hs.screen !== 'resume') { e.preventDefault(); location.hash = '#/start'; }
  });

  // ---------- routing ----------
  function route() {
    const r = location.hash.replace(/^#/, '');
    if (r === '/helper/results') {
      if (!hs.ans.vibe || !hs.ans.who || !hs.ans.known) { hs.step = 0; return show('quiz'); }
      return show('results');
    }
    if (r === '/helper') { if (hs.screen !== 'quiz' && hs.step === 0) track('helper_start'); return show('quiz'); }
    if (r === '' || r === '/' || r === '/start') return show('welcome');
    hideOverlay();
    if (r === '/plan' && !(state.start && state.end)) { setPlannerCity(hs.city); updateDateNote(); }
  }
  window.addEventListener('hashchange', route);

  // ---------- planner decorations ----------
  function isShort(name) {
    const ids = hs.short[state.city] || [];
    if (!ids.length) return false;
    const g = entryForName(state.city, name);
    return !!(g && ids.includes(g.id));
  }
  function decorateSidebar() {
    const list = $id('musicalList');
    if (!list) return;
    const rows = [...list.querySelectorAll('.musical-row')];
    const top = [];
    for (const row of rows) {
      const label = row.querySelector('label[data-show]');
      if (!label || !isShort(label.dataset.show)) continue;
      row.classList.add('mh-short');
      const b = label.querySelector('b');
      if (b && !b.querySelector('.mh-badge')) b.insertAdjacentHTML('beforeend', '<span class="mh-badge">♥ Shortlist</span>');
      top.push(row);
    }
    for (let i = top.length - 1; i >= 0; i--) list.prepend(top[i]);
  }
  function decorateDay() {
    document.querySelectorAll('#matineeList .show-card, #eveningList .show-card, #pcList .show-card, #dbdList .show-card').forEach(card => {
      const t = card.querySelector('.show-title[data-show]');
      if (!t || !isShort(t.dataset.show)) return;
      card.classList.add('mh-short-card');
      if (!t.querySelector('.mh-badge')) t.insertAdjacentHTML('beforeend', '<span class="mh-badge">♥ Shortlist</span>');
    });
  }
  function renderBanner() {
    const layout = document.querySelector('main .layout');
    if (!layout) return;
    let banner = $id('mhBanner');
    const ids = hs.short[state.city] || [];
    if (!state.start || !ids.length) { if (banner) banner.remove(); return; }
    if (!banner) {
      banner = document.createElement('section');
      banner.id = 'mhBanner';
      banner.className = 'mh-banner';
      banner.setAttribute('aria-label', 'Your shortlist');
      layout.before(banner);
      banner.addEventListener('click', onBannerClick);
    }
    const live = liveKeys(state.city);
    const entries = ids.map(id => byId(state.city, id)).filter(Boolean);
    const missing = live ? entries.filter(g => !live.has(g.id)) : [];
    const shows = state.data?.[state.city]?.shows || [];
    const onlyMode = shows.length > 0 && shows.every(s => isShort(s.name) ? !state.excluded[state.city].has(s.name) : state.excluded[state.city].has(s.name));
    banner.innerHTML = `<div class="mh-banner-head"><span class="mh-banner-title">♥ Your shortlist from the helper</span><div class="tools">
        <button type="button" data-bact="${onlyMode ? 'all' : 'only'}">${onlyMode ? 'Show all musicals' : 'Show only my shortlist'}</button>
        <button type="button" data-bact="edit">Edit shortlist</button>
        <button type="button" data-bact="clear">Remove shortlist</button></div></div>
      <div class="mh-banner-chips">${entries.map(g => `<span class="mh-chip${live && !live.has(g.id) ? ' off' : ''}">${h(g.title)}</span>`).join('')}</div>
      ${missing.length ? `<div class="small">${missing.map(g => h(g.title)).join(', ')} ${missing.length === 1 ? 'isn’t' : 'aren’t'} playing on your dates.${vibesOf(hs.ans).length && hs.ans.who ? ` <button type="button" class="mh-swap" data-bact="swap">Swap for matches that are playing</button>` : ''}</div>` : '<div class="small">Shortlisted shows are marked ♥ in the musicals list and in each day’s performances.</div>'}`;
  }
  function onBannerClick(e) {
    const b = e.target.closest('[data-bact]');
    if (!b) return;
    const act = b.dataset.bact;
    const shows = state.data?.[state.city]?.shows || [];
    if (act === 'only') { for (const s of shows) isShort(s.name) ? state.excluded[state.city].delete(s.name) : state.excluded[state.city].add(s.name); }
    else if (act === 'all') { for (const s of shows) state.excluded[state.city].delete(s.name); }
    else if (act === 'edit') { hs.city = state.city; hs.hearts = new Set(hs.short[hs.city]); location.hash = hs.ans.vibe ? '#/helper/results' : '#/helper'; return; }
    else if (act === 'clear') { hs.short[state.city] = []; persist(); }
    // 14 Dec 2026: the shortlist is made before the dates are chosen, so some shows on it may not play on the
    // trip. This swaps those for the next best matches from the same answers that do play on the dates.
    else if (act === 'swap') {
      const live = liveKeys(state.city);
      if (!live) return;
      const ids = hs.short[state.city] || [];
      const keep = ids.filter(id => live.has(id));
      hs.city = state.city;
      const add = rank(state.city).items.map(x => x.g.id).filter(id => !keep.includes(id)).slice(0, ids.length - keep.length);
      hs.short[state.city] = [...keep, ...add];
      persist();
    }
    try { save(); } catch {}
    refreshPlanner();
  }
  function refreshPlanner() {
    try { renderSidebar(); renderDay(); } catch (e) { console.error(e); }
  }

  if (typeof window.renderSidebar === 'function') {
    const orig = window.renderSidebar;
    window.renderSidebar = function (...args) {
      const r = orig.apply(this, args);
      try { decorateSidebar(); renderBanner(); } catch (e) { console.error(e); }
      return r;
    };
  }
  if (typeof window.renderDay === 'function') {
    const orig = window.renderDay;
    window.renderDay = function (...args) {
      const r = orig.apply(this, args);
      try { decorateDay(); } catch (e) { console.error(e); }
      return r;
    };
  }

  // "Help me choose" entry point inside the planner.
  const tools = document.querySelector('.trip-bar .tools');
  if (tools && !$id('helperBtn')) {
    const btn = document.createElement('button');
    btn.id = 'helperBtn';
    btn.type = 'button';
    btn.textContent = 'Help me choose';
    btn.onclick = () => { hs.city = state.city; hs.step = 0; location.hash = '#/helper'; };
    tools.prepend(btn);
  }
  $id('startCity')?.addEventListener('change', updateDateNote);

  // ---------- start ----------
  // The shared-plan importer strips ?plan= from the URL before this script runs, so the flag is captured in <head>.
  const sharedPlan = window.MH_SHARED_PLAN || new URLSearchParams(location.search).has('plan');
  if (sharedPlan) {
    // Shared plans open straight into the planner.
    hideOverlay();
  } else {
    // Deep links from the show pages: /?city=london&show=hamilton#/plan adds the show to the shortlist
    // and opens the opening screen's calendar for that city (see "no dates yet" below).
    const params = new URLSearchParams(location.search);
    const linkCity = params.get('city');
    if (CITIES.includes(linkCity)) {
      hs.city = linkCity;
      window.MH_CITY_LINK = true; // the address loses ?city= below; booking-checklist.js still needs to know
      const linkShow = params.get('show');
      if (linkShow && byId(linkCity, linkShow)) {
        hs.linkShow = { city: linkCity, id: linkShow };
        if (!hs.short[linkCity].includes(linkShow)) hs.short[linkCity].push(linkShow);
      }
      persist();
      setPlannerCity(linkCity);
      history.replaceState(null, '', location.pathname + (location.hash || '#/plan'));
    }
    // 25 Dec 2026: the planner links on the guide and show pages (#/plan) arrive with no dates yet. They
    // used to open the older dates window, where on a phone the calendar is low and Continue is below the
    // screen; now they open the opening screen's calendar, with the link's city chosen. The one exception:
    // back from a ticket site within 6 hours, when booking-checklist.js reopens "Book your tickets" itself.
    const reopening = () => { try { const t = JSON.parse(localStorage.getItem('musicalPlannerTrip') || 'null'); return !CITIES.includes(linkCity) && savedShowCount() > 0 && !!(t && t.booking) && t.end >= todayISO() && Date.now() - (t.at || 0) < 6 * 60 * 60 * 1000; } catch { return false; } };
    // A reload inside the planner is not such a link: it keeps the dates window with "Resume my trip".
    const reloaded = () => { try { return performance.getEntriesByType('navigation')[0].type === 'reload'; } catch { return false; } };
    const noDatesYet = location.hash === '#/plan' && !(state.start && state.end) && !reloaded() && !reopening();
    if (!location.hash || noDatesYet) history.replaceState(null, '', location.pathname + location.search + '#/start');
    // A new visit (not a reload in the same tab) that lands on the opening screen with a plan saved is asked
    // first whether to continue it. booking-checklist.js waits for the answer (window.MH_RESUME_ASK).
    let newVisit = false;
    try { newVisit = !sessionStorage.getItem(RESUME_SEEN); sessionStorage.setItem(RESUME_SEEN, '1'); } catch {}
    const r = location.hash.replace(/^#/, '');
    if (newVisit && !noDatesYet && !CITIES.includes(linkCity) && (r === '' || r === '/' || r === '/start') && savedShowCount() > 0) {
      window.MH_RESUME_ASK = true;
      show('resume');
    } else route();
  }
})();
