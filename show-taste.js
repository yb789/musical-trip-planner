// The matching behind "Help me choose" (1 Jan 2027, Yuval's choice A, "This or that").
// Every show has seven scores from 0 to 3 (data/show-tastes.json) and every answer asks for some of them.
// Before this a show had one or two mood labels, so many shows were level and the one closing soonest came
// first: in London the first suggestion closed within ten days in 104 of 180 answers, "dark" found one show,
// and "famous" or "hidden gems" often gave the same list.
// No page code here: show-helper.js uses it through window.mhTaste, and the tests run it on its own.
(root => {
  const KEYS = ['wow', 'heart', 'funny', 'dark', 'party', 'hits', 'famous'];
  // Two pictures a question (pic: static/pictures/choose/<pic>.webp). want: what the answer asks for (minus = the opposite).
  const DUELS = [
    { q: 'Which night sounds better?', a: { t: 'Jaws drop', s: 'Huge sets and stage magic', pic: 'jaws', want: { wow: 3 } }, b: { t: 'Close enough to touch', s: 'A small stage and big voices', pic: 'close', want: { wow: -2 } } },
    { q: 'How do you want to leave?', a: { t: 'Aching from laughing', s: 'Silly, sharp, a bit cheeky', pic: 'laugh', want: { funny: 2, heart: -1 } }, b: { t: 'Wiping away a tear', s: 'A story that stays with you', pic: 'tear', want: { heart: 2, funny: -1 } } },
    { q: 'And the songs?', a: { t: 'I know every word', s: 'Hits you can hum already', pic: 'known', want: { hits: 2, party: 1 } }, b: { t: 'Brand new to me', s: 'Songs written for the show', pic: 'new', want: { hits: -2 } } },
    { q: 'Pick a mood.', a: { t: 'Sunshine', s: 'Bright, warm, everyone up dancing', pic: 'sunshine', want: { dark: -2, party: 1 } }, b: { t: 'Shadows', s: 'Secrets, danger and candlelight', pic: 'shadows', want: { dark: 2, party: -1 } } },
    { q: 'Last one. Which is more you?', a: { t: 'The big name', s: 'The one everybody talks about', pic: 'famous', want: { famous: 2 } }, b: { t: 'The secret find', s: 'The one you tell friends about', pic: 'secret', want: { famous: -2 } } }
  ];
  // What a reason says when the show has it (2 or 3) and the visitor asked for it, or has none of it (0) and
  // the visitor asked for the opposite. Nothing in between is ever given as a reason.
  const WORDS = {
    wow: ['big, jaw-dropping staging', 'a small, close-up staging'], heart: ['a story that moves you', ''], funny: ['properly funny', ''],
    dark: ['dark and gripping', 'sunny from start to finish'], party: ['songs to dance to', ''], hits: ['songs you already know', 'songs written for the show'], famous: ['a famous title', 'a secret find']
  };
  // A show added to the guide since the scores were written: read them from its mood labels. What the labels
  // don't say stays in the middle (1.5), where it counts for nothing and is never given as a reason.
  function fromVibes(g) {
    const has = v => (g.vibes || []).includes(v);
    return { wow: has('spectacle') ? 3 : 1, heart: has('emotional') ? 3 : 1, funny: has('comedy') ? 3 : 1, dark: has('dark') ? 3 : 1, party: has('feelgood') ? 2 : 1, hits: 1.5, famous: g.familiar ? 2 : 0 };
  }
  const taste = (g, row) => Array.isArray(row) && row.length === KEYS.length ? Object.fromEntries(KEYS.map((k, i) => [k, row[i]])) : fromVibes(g);
  const complete = d => Array.isArray(d) && d.length === DUELS.length && d.every(x => x === 'a' || x === 'b');
  function wishes(d) {
    const p = {};
    DUELS.forEach((q, i) => { const w = q[d[i]] && q[d[i]].want; for (const k in w || {}) p[k] = (p[k] || 0) + w[k]; });
    return p;
  }
  // Missing a wish costs more than meeting one earns, so a show can't win while it is the opposite of an answer.
  const score = (t, p) => KEYS.reduce((n, k) => { const x = (p[k] || 0) * (t[k] - 1.5); return n + (x < 0 ? x * 1.7 : x); }, 0);
  // Up to three reasons, the strongest first.
  function why(t, p) {
    return KEYS.map(k => [k, (p[k] || 0) * (t[k] - 1.5)]).filter(([k, x]) => x > 0 && (p[k] > 0 ? t[k] >= 2 : t[k] === 0))
      .sort((a, b) => b[1] - a[1]).map(([k]) => WORDS[k][p[k] > 0 ? 0 : 1]).filter(Boolean).slice(0, 3);
  }
  // With children: only shows that suit them. With teenagers: no adults-only shows.
  const suits = (g, who) => who === 'family' ? g.audience === 'family' : who === 'teens' ? g.audience !== 'adults' : true;
  root.mhTaste = { KEYS, DUELS, taste, complete, wishes, score, why, suits };
})(typeof window !== 'undefined' ? window : globalThis);
