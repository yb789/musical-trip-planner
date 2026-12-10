import fs from 'node:fs';

// A ✕ to close every window that opens over the planner (2026-12-10, Yuval). See close-x.js.
// Runs last, after every patch that creates or changes a window.

const file = 'index.html';
let s = fs.readFileSync(file, 'utf8');
if (s.includes('CLOSE_X_PATCH')) { console.log('patch-close-x: already applied.'); process.exit(0); }

function mustReplace(search, replacement, label) {
  const n = s.split(search).length - 1;
  if (n !== 1) { console.error(`patch-close-x: expected one match for "${label}", found ${n}`); process.exit(1); }
  s = s.replace(search, () => replacement);
}

const css = fs.readFileSync('close-x.css', 'utf8');
const js = fs.readFileSync('close-x.js', 'utf8');
mustReplace('</head>', `<style id="close-x-css">/* CLOSE_X_PATCH */\n${css}</style>\n</head>`, 'head');
mustReplace('</body>', `<script id="close-x-script">\n${js}\n</script>\n</body>`, 'body');

fs.writeFileSync(file, s);
console.log('patch-close-x: ✕ on every planner window.');
