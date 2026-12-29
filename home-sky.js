// The drawn skyline at the top of the opening screen (29 Dec 2026, Yuval: "the home page now looks very
// dull", then "B. City at dusk"). Our own drawings, as inline SVG: no image files and no photos to license.
// homeSky(city) gives two pictures of the same city, a tall one for phones and a wide one for computers;
// show-helper.css shows the one that fits. Inlined by patch-show-helper.mjs, before show-helper.js.
function homeSky(city) {
  const ny = city === 'broadway';
  const ground = ny ? '#0a1236' : '#2b0f40';
  const rect = (x, y, w, h, fill) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
  // A fixed pattern of lit windows, so the picture is the same on every redraw.
  const windows = (x, y, w, h, fill) => {
    let d = '';
    for (let i = x + 4; i < x + w - 4; i += 8) for (let j = y + 7; j < y + h - 4; j += 11) if (Math.abs(i * 7 + j * 13) % 5 > 1) d += `M${i} ${j}h3v5h-3z`;
    return `<path d="${d}" fill="${fill}"/>`;
  };
  const block = (x, y, w, fill) => rect(x, y, w, 212 - y, fill) + windows(x, y, w, 212 - y, '#ffd27a');

  function london() {
    let wheel = '', pods = '';
    for (let a = 0; a < 16; a++) {
      const x = (248 + 42 * Math.cos(a * Math.PI / 8)).toFixed(1), y = (140 + 42 * Math.sin(a * Math.PI / 8)).toFixed(1);
      wheel += `M248 140L${x} ${y}`;
      pods += `<circle cx="${x}" cy="${y}" r="3"/>`;
    }
    return `<g fill="#a3486f"><path d="M0 150h52v-12h34v74H0zM92 212v-60h10a22 24 0 0 1 44 0h10v60zM122 116h4v16h-4zM165 146h40v66h-40zM356 212l10-138 10 138z"/></g>
      <path d="${wheel}" stroke="#ffd9e6" stroke-width=".7"/><circle cx="248" cy="140" r="42" fill="none" stroke="#fff" stroke-width="3"/><g fill="#fff2c4">${pods}</g><path d="M248 140l-20 72M248 140l20 72" stroke="#fff" stroke-width="3"/>
      ${block(0, 168, 40, '#4a1a5e')}${block(40, 176, 58, '#5a2168')}${block(276, 172, 50, '#4a1a5e')}${block(100, 180, 96, '#4a1a5e')}
      ${rect(322, 92, 26, 120, '#e0a45c')}${rect(340, 92, 8, 120, '#a8683d')}<path d="M319 92h32l-5-16h-22z" fill="#8a4a35"/><path d="M325 76h20l-10-30z" fill="#5a2c3e"/><circle cx="335" cy="106" r="9.5" fill="#fffbe6" stroke="#5a2c3e" stroke-width="1.6"/><path d="M335 99v7l5 2" fill="none" stroke="#2a1430" stroke-width="1.6"/><path d="M328 124v81M334 124v81" stroke="#a8683d"/>
      <path d="M-40 197Q200 187 440 197V212H-40z" fill="${ground}"/>
      <g transform="translate(150 174)">${rect(0, 0, 46, 19, '#e3283d')}<path d="M4 3h7v5H4zM14 3h7v5h-7zM24 3h7v5h-7zM34 3h7v5h-7zM4 11h7v4H4zM14 11h7v4h-7zM24 11h7v4h-7z" fill="#ffe9a8"/><circle cx="11" cy="19" r="3.500" fill="#111"/><circle cx="35" cy="19" r="3.500" fill="#111"/></g>`;
  }
  function newYork() {
    return `<path d="M0 140h34v72H0zM60 126h28v86H60zM180 132h34v80h-34zM372 120h28v92h-28z" fill="#5a6fc4"/>
      <path d="M236 212v-94h6V96h6V80h6l3-36 3 36h6v16h6v22h6v94z" fill="#33479f"/>${windows(238, 118, 40, 94, '#ffe08a')}
      ${rect(322, 104, 30, 108, '#263783')}<path d="M322 104Q337 92 337 52Q337 92 352 104z" fill="#dfe8ff"/>${windows(322, 108, 30, 104, '#ffe08a')}
      ${block(0, 166, 46, '#1b2968')}${block(46, 174, 40, '#243479')}${block(196, 168, 40, '#1b2968')}${block(278, 160, 42, '#1b2968')}${block(354, 158, 46, '#1b2968')}
      <g transform="translate(0 9)">${rect(92, 140, 46, 72, '#121c4e')}${rect(96, 144, 38, 28, '#ff4f7b')}<path d="M115 148l3 7 8 .6-6 5 2 8-7-4-7 4 2-8-6-5 8-.6z" fill="#fff3b0"/>${rect(96, 176, 38, 16, '#ffc531')}
      ${rect(142, 152, 50, 60, '#0e1640')}${rect(146, 156, 42, 20, '#2fd3c6')}<path d="M152 171q7-14 14 0q7-14 14 0" fill="none" stroke="#fff" stroke-width="3"/>${rect(146, 180, 42, 14, '#ff7a3d')}</g>
      ${rect(-40, 200, 480, 12, ground)}
      <g transform="translate(212 179)"><path d="M0 14V8h8l5-7h16l6 7h9v6z" fill="#ffc531"/><path d="M11 8l4-5h5v5zM22 8V3h6l4 5z" fill="#14205a"/><circle cx="10" cy="14" r="3.500" fill="#111"/><circle cx="34" cy="14" r="3.500" fill="#111"/></g>`;
  }
  const art = ny ? newYork() : london();
  // Plain houses along the whole width behind the wide picture, so very wide screens have no gap.
  let row = '';
  for (let i = 0; i < 40; i++) row += block(i * 50, 148 + (i * 37 % 5) * 7, 50, ny ? (i % 2 ? '#2d44a0' : '#263a90') : (i % 2 ? '#8a3270' : '#7a2a6c'));
  return `<svg class="mh-sky mh-sky-phone" viewBox="0 0 390 202" preserveAspectRatio="xMaxYMax slice" aria-hidden="true" focusable="false"><g transform="translate(20 -45) scale(.95)">${block(-40, 172, 40, ny ? '#243479' : '#5a2168')}${art}</g>${rect(0, 142, 390, 60, ground)}</svg>
    <svg class="mh-sky mh-sky-wide" viewBox="0 0 2000 300" width="2000" height="300" aria-hidden="true" focusable="false"><g transform="translate(0 12)">${row}</g><g transform="translate(1040 -44) scale(1.35)">${art}</g>${rect(0, 222, 2000, 78, ground)}</svg>`;
}
