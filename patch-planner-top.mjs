import fs from 'node:fs';

// The top of the planner, made short (UX review of 10 Dec 2026, batch B; Yuval 14 Dec 2026). See
// planner-top.js. Runs last: it moves buttons that earlier patches create.

const file = 'index.html';
let s = fs.readFileSync(file, 'utf8');
if (s.includes('PLANNER_TOP_PATCH')) { console.log('patch-planner-top: already applied.'); process.exit(0); }

function mustReplace(search, replacement, label) {
  const n = s.split(search).length - 1;
  if (n !== 1) { console.error(`patch-planner-top: expected one match for "${label}", found ${n}`); process.exit(1); }
  s = s.replace(search, () => replacement);
}

const css = fs.readFileSync('planner-top.css', 'utf8');
const js = fs.readFileSync('planner-top.js', 'utf8');
mustReplace('</head>', `<style id="planner-top-css">/* PLANNER_TOP_PATCH */\n${css}</style>\n</head>`, 'head');
mustReplace('</body>', `<script id="planner-top-script">\n${js}\n</script>\n</body>`, 'body');

fs.writeFileSync(file, s);
console.log('patch-planner-top: short planner top.');
