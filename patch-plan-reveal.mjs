import fs from 'node:fs';

// The trip as an animated calendar before tickets and PDF (2026-12-10, Yuval). See plan-reveal.js.
// Runs after every patch that changes the "Finish planning" window and before patch-close-x.mjs.

const file = 'index.html';
let s = fs.readFileSync(file, 'utf8');
if (s.includes('PLAN_REVEAL_PATCH')) { console.log('patch-plan-reveal: already applied.'); process.exit(0); }

function mustReplace(search, replacement, label) {
  const n = s.split(search).length - 1;
  if (n !== 1) { console.error(`patch-plan-reveal: expected one match for "${label}", found ${n}`); process.exit(1); }
  s = s.replace(search, () => replacement);
}
if (!s.includes('<div id="finishConfirm">')) { console.error('patch-plan-reveal: "Finish planning" window not found'); process.exit(1); }

const css = fs.readFileSync('plan-reveal.css', 'utf8');
const js = fs.readFileSync('plan-reveal.js', 'utf8');
mustReplace('</head>', `<style id="plan-reveal-css">/* PLAN_REVEAL_PATCH */\n${css}</style>\n</head>`, 'head');
mustReplace('</body>', `<script id="plan-reveal-script">\n${js}\n</script>\n</body>`, 'body');

fs.writeFileSync(file, s);
console.log('patch-plan-reveal: the trip as an animated calendar after "Finish planning".');
