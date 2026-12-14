// "Add to Home Screen" tip for iPhone and iPad (Yuval, 26 Nov 2026).
// There is no App Store app yet, but Safari can put the site on the home screen, where it opens
// full screen like an app (site.webmanifest: display "standalone"). This script shows a short tip
// saying how, at the top of the planner and of every site page:
//   - only on iPhone / iPad (iPadOS also reports itself as "Macintosh", with a touch screen);
//   - never when the site is already running from the home screen;
//   - "Not now" hides it for 30 days on that device (localStorage; if storage is blocked, for this page only);
//   - not on a first visit (UX review of 10 Dec 2026, finding 18: it took the top of the planner before
//     the person knew whether they liked the site). It shows from the second visit (a new tab or a
//     reopened browser; a reload is the same visit), or as soon as the saved plan holds a chosen show.
// The tip sits in the page's normal flow (not fixed), so it never covers buttons such as "Go to planner".
(function () {
  if (window.mtpIosInstall) return;
  window.mtpIosInstall = true;

  var KEY = 'mtp_ios_install_hidden';
  var DAYS = 30;
  var ua = navigator.userAgent || '';
  var ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  var standalone = navigator.standalone === true ||
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  if (!ios || standalone) return;
  try {
    var hiddenAt = Number(localStorage.getItem(KEY));
    if (hiddenAt && Date.now() - hiddenAt < DAYS * 864e5) return;
  } catch (e) { /* storage blocked: show the tip */ }
  if (!wanted()) return;

  // Second visit or later, or a show already chosen in the planner.
  function wanted() {
    try {
      var VISITS = 'mtp_ios_visits';
      var visits = Number(localStorage.getItem(VISITS)) || 0;
      if (!sessionStorage.getItem(VISITS)) {
        visits += 1;
        localStorage.setItem(VISITS, String(visits));
        sessionStorage.setItem(VISITS, '1');
      }
      if (visits >= 2) return true;
      var plan = JSON.parse(localStorage.getItem('musicalPlannerLive') || 'null');
      var all = plan && plan.choices ? plan.choices : {};
      for (var city in all) {
        for (var day in all[city]) {
          var c = all[city][day] || {};
          for (var slot in c) if (c[slot]) return true;
        }
      }
      return false;
    } catch (e) { return true; /* storage blocked: as before */ }
  }

  // Safari's Share symbol: a box with an arrow pointing up.
  var shareIcon = '<svg aria-hidden="true" width="15" height="18" viewBox="0 0 15 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M7.5 11.5V1.5M4.2 4.6 7.5 1.3l3.3 3.3"/><path d="M5 7.5H2.6A1.1 1.1 0 0 0 1.5 8.6v7.3A1.1 1.1 0 0 0 2.6 17h9.8a1.1 1.1 0 0 0 1.1-1.1V8.6a1.1 1.1 0 0 0-1.1-1.1H10"/></svg>';

  var css = '#mtpIosInstall{display:flex;align-items:center;gap:10px;margin:0;padding:10px 14px;background:#17130f;color:#f5f1e8;' +
    'font:14px/1.4 Inter,system-ui,-apple-system,"Segoe UI",sans-serif}' +
    '#mtpIosInstall p{margin:0;flex:1}' +
    '#mtpIosInstall .ii-share{display:inline-flex;vertical-align:-3px;margin:0 2px;color:#d9b45a}' +
    '#mtpIosInstall b{color:#d9b45a;font-weight:600}' +
    '#mtpIosInstall button{flex:none;min-height:36px;padding:6px 12px;border:1px solid #6b5c45;border-radius:8px;background:transparent;' +
    'color:#f5f1e8;font:inherit;cursor:pointer}';

  function show() {
    if (document.getElementById('mtpIosInstall')) return;
    var style = document.createElement('style');
    style.id = 'mtpIosInstallStyle';
    style.textContent = css;
    document.head.appendChild(style);

    var bar = document.createElement('div');
    bar.id = 'mtpIosInstall';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Add Musical Trip Planner to your home screen');
    bar.innerHTML = '<p>Use the planner like an app: tap <span class="ii-share" title="Share">' + shareIcon +
      '</span> <b>Share</b>, then <b>Add to Home Screen</b>.</p><button type="button">Not now</button>';
    bar.querySelector('button').addEventListener('click', function () {
      try { localStorage.setItem(KEY, String(Date.now())); } catch (e) { /* hide for this page only */ }
      bar.remove();
    });
    document.body.insertBefore(bar, document.body.firstChild);
  }

  if (document.body) show();
  else document.addEventListener('DOMContentLoaded', show);
})();
