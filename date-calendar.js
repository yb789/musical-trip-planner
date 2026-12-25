(() => {
  // This enhancement runs after the original planner script and overrides only
  // date-selection/range behavior. Existing show selection, ticket links,
  // calendar addresses, exports and duplicate-show handling remain intact.

  state.segments = [];

  const dateOverlay = $('dateOverlay');
  dateOverlay.innerHTML = `
    <div class="modal date-picker-modal">
      <h2>Choose your city and trip dates</h2>
      <div id="savedNotice" class="saved-notice hidden">
        <div id="savedNoticeText"></div>
        <div class="actions">
          <button id="savedKeep" type="button">Keep them</button>
          <button id="savedClear" type="button" class="danger">Start fresh</button>
        </div>
      </div>
      <p class="small">Choose the city, then pick your trip dates on the calendar. Use the arrows to move between months.</p>
      <div class="field city-field">
        <span class="city-pick-label" id="cityPickLabel">Which city are you going to?</span>
        <div class="city-pick" role="radiogroup" aria-labelledby="cityPickLabel">
          <button type="button" class="city-card" data-city-pick="london" role="radio" aria-checked="false">
            <span class="city-flag" aria-hidden="true">🇬🇧</span>
            <span class="city-text"><b>London</b><small>West End theatres</small></span>
            <span class="city-tick" aria-hidden="true">✓</span>
          </button>
          <button type="button" class="city-card" data-city-pick="broadway" role="radio" aria-checked="false">
            <span class="city-flag" aria-hidden="true">🗽</span>
            <span class="city-text"><b>New York</b><small>Broadway theatres</small></span>
            <span class="city-tick" aria-hidden="true">✓</span>
          </button>
        </div>
        <select id="startCity" class="city-select-hidden" tabindex="-1" aria-hidden="true">
          <option value="london">🇬🇧 London · West End</option>
          <option value="broadway">🗽 New York · Broadway</option>
        </select>
        <div id="cityConfirm" class="city-confirm" aria-live="polite"></div>
      </div>
      <div id="pickerHint" class="picker-hint" aria-live="polite"><span class="picker-step">1</span><span id="pickerHintText">Click your <b>start</b> date</span></div>
      <div class="range-picker-head">
        <button id="pickerPrev" type="button" aria-label="Previous month">←</button>
        <strong id="pickerMonthLabel"></strong>
        <button id="pickerNext" type="button" aria-label="Next month">→</button>
      </div>
      <div class="picker-weekdays">
        <span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span><span>Sun</span>
      </div>
      <div id="pickerCalendar" class="picker-calendar"></div>
      <div id="rangeParts" class="range-parts"></div>
      <div id="dateCountNote" class="date-count-note"></div>
      <div id="kindPick" class="kind-pick"></div>
      <div id="dateError" class="error"></div>
      <div class="actions"><a class="back-start" href="#/start">← Back to the start screen</a><button id="continueBtn" class="primary">Continue to planner</button></div>
    </div>`;

  const warning = document.createElement('div');
  warning.id = 'longTripOverlay';
  warning.className = 'overlay warning-overlay hidden';
  warning.innerHTML = `
    <div class="modal">
      <h2>Long trip selected</h2>
      <p id="longTripText"></p>
      <p class="small">The planner can continue. To keep each live search manageable, it will automatically search the schedule in blocks of up to 21 days.</p>
      <div class="actions">
        <button id="longTripEdit" type="button">Go back and edit</button>
        <button id="longTripContinue" type="button" class="primary">Yes, continue</button>
      </div>
    </div>`;
  document.body.appendChild(warning);

  let picker = { month: null, activePart: 0, ranges: [{ start: '', end: '' }], split: false };

  // CITY_CONFIRM_PATCH (5 Nov 2026): make the chosen city impossible to miss on the date dialog.
  // Two big city buttons replace the small dropdown; the hidden <select id="startCity"> stays the
  // single source of truth because other scripts read its value, set it, and listen for 'change'.
  const CITY_INFO = {
    london: { flag: '🇬🇧', name: 'London', area: 'West End', full: 'London · West End' },
    broadway: { flag: '🗽', name: 'New York', area: 'Broadway', full: 'New York · Broadway' }
  };
  const citySelect = $('startCity');
  const pickedCity = () => (CITY_INFO[citySelect.value] ? citySelect.value : 'london');
  let lastSyncedCity = null;
  let switchedWithDates = false;
  function syncCityUI() {
    const city = pickedCity();
    const info = CITY_INFO[city];
    document.querySelectorAll('[data-city-pick]').forEach(b => {
      const on = b.dataset.cityPick === city;
      b.classList.toggle('selected', on);
      b.setAttribute('aria-checked', String(on));
    });
    if (lastSyncedCity !== city) switchedWithDates = !!lastSyncedCity && picker.ranges.some(r => r?.start);
    $('cityConfirm').innerHTML = switchedWithDates
      ? `Switched to <b>${info.flag} ${info.full}</b> — your dates are kept.`
      : `You are planning a trip to <b>${info.flag} ${info.full}</b>. Shows and times will be for ${info.name}.`;
    $('continueBtn').textContent = `Continue to the ${info.area} planner →`;
    $('continueBtn').setAttribute('aria-label', `Continue to the ${info.full} planner`);
    document.querySelector('.date-picker-modal').dataset.city = city;
    if (document.body.dataset.city !== city && !document.querySelector('#dateOverlay.hidden')) document.body.dataset.city = city;
    lastSyncedCity = city;
    if ($('pickerMonthLabel').textContent) renderPicker();
  }
  // Some scripts set startCity.value directly (no 'change' event), so watch the property itself.
  const valueDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  Object.defineProperty(citySelect, 'value', {
    configurable: true,
    get() { return valueDesc.get.call(this); },
    set(v) { const before = valueDesc.get.call(this); valueDesc.set.call(this, v); if (before !== valueDesc.get.call(this)) syncCityUI(); }
  });
  citySelect.addEventListener('change', syncCityUI);
  document.querySelectorAll('[data-city-pick]').forEach(b => {
    b.onclick = () => {
      if (citySelect.value === b.dataset.cityPick) return;
      citySelect.value = b.dataset.cityPick;
      citySelect.dispatchEvent(new Event('change', { bubbles: true }));
    };
  });
  // Arrow keys move between the two city buttons (radio-group behaviour).
  document.querySelector('.city-pick').addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const other = document.querySelector(`[data-city-pick]:not([data-city-pick="${pickedCity()}"])`);
    other.click(); other.focus();
  });
  let pendingPlan = null;

  // NO_PAST_DATES_PATCH: trip planning is only allowed for today or future dates.
  function localTodayISO(){
    const now=new Date();
    return iso(new Date(now.getFullYear(),now.getMonth(),now.getDate(),12));
  }
  function isPastTripDate(date){
    return String(date||'') < localTodayISO();
  }

  function monthDate() {
    return picker.month || new Date(new Date().getFullYear(), new Date().getMonth(), 1, 12);
  }

  function setMonthFromISO(value) {
    const d = value ? parseISO(value) : new Date();
    picker.month = new Date(d.getFullYear(), d.getMonth(), 1, 12);
  }

  function rangeLabel(range) {
    if (!range?.start) return 'Choose dates';
    if (!range.end) return `${fmt(range.start, { day: 'numeric', month: 'short', year: 'numeric' })} → choose end date`;
    return `${fmt(range.start, { day: 'numeric', month: 'short', year: 'numeric' })} – ${fmt(range.end, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  }

  function datesForRanges(ranges) {
    const result = new Set();
    for (const range of ranges || []) {
      if (!range?.start || !range?.end) continue;
      let d = range.start;
      let guard = 0;
      while (d <= range.end && guard++ < 3660) {
        result.add(d);
        d = addDays(d, 1);
      }
    }
    return [...result].sort();
  }

  function pickerDayCount() {
    return datesForRanges(picker.ranges).length;
  }

  function inRange(date, range) {
    return !!(range?.start && range?.end && date >= range.start && date <= range.end);
  }

  // KIND_PICK_PATCH (6 Nov 2026, Yuval): the show types chosen on the start screen are shown here and
  // can be changed before Continue. show-helper.js owns the list (window.mhKindChoices / mhSetKind).
  function renderKindPick() {
    const box = $('kindPick');
    if (!box) return;
    if (typeof window.mhKindChoices !== 'function') { box.innerHTML = ''; return; }
    const list = window.mhKindChoices(pickedCity());
    const chosen = list.filter(k => k.on).map(k => k.label);
    box.innerHTML = `<div class="kind-pick-head"><b id="kindPickLabel">Show types in your planner</b><span class="kind-pick-sum">${esc(chosen.join(' · '))}</span></div>
      <div class="kind-pick-row" role="group" aria-labelledby="kindPickLabel">${list.map(k => `<label class="kind-chip${k.id === 'musical' ? ' fixed' : ''}"><input type="checkbox" data-kind-pick="${k.id}" ${k.on ? 'checked' : ''} ${k.id === 'musical' ? 'disabled' : ''}> ${esc(k.label)}</label>`).join('')}</div>
      <p class="kind-pick-note">Musicals are always included. Tick the other types you want to see; you can change this again later.</p>`;
    box.querySelectorAll('[data-kind-pick]').forEach(i => {
      i.onchange = () => { window.mhSetKind(i.dataset.kindPick, i.checked); };
    });
  }
  document.addEventListener('mh-kinds-change', renderKindPick);
  window.addEventListener('load', renderKindPick); // show-helper.js may be inlined after this script

  function renderPicker() {
    const current = monthDate();
    const y = current.getFullYear();
    const m = current.getMonth();
    $('pickerMonthLabel').innerHTML = `${current.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })} <span class="month-city">${CITY_INFO[pickedCity()].flag} ${CITY_INFO[pickedCity()].name}</span>`;
    const todayForNav=parseISO(localTodayISO());
    const firstAllowedMonth=new Date(todayForNav.getFullYear(),todayForNav.getMonth(),1,12);
    $('pickerPrev').disabled=current<=firstAllowedMonth;

    const grid = $('pickerCalendar');
    grid.innerHTML = '';
    const first = (new Date(y, m, 1, 12).getDay() + 6) % 7;
    const total = new Date(y, m + 1, 0, 12).getDate();

    for (let i = 0; i < first; i++) {
      const blank = document.createElement('div');
      blank.className = 'picker-blank';
      grid.appendChild(blank);
    }

    for (let n = 1; n <= total; n++) {
      const date = iso(new Date(y, m, n, 12));
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'picker-day';
      button.textContent = n;
      button.title = fmt(date);
      const past=isPastTripDate(date);
      if(past){
        button.classList.add('past-date');
        button.disabled=true;
        button.setAttribute('aria-disabled','true');
        button.title=`${fmt(date)} — past date`;
      }

      const active = picker.ranges[picker.activePart] || {};
      if (inRange(date, active)) button.classList.add('in-range');
      if (date === active.start) button.classList.add('range-start');
      if (date === active.end) button.classList.add('range-end');
      if (picker.ranges.some((r, i) => i !== picker.activePart && inRange(date, r))) button.classList.add('other-range');

      if(!past) button.onclick = () => chooseDate(date);
      grid.appendChild(button);
    }

    $('rangeParts').innerHTML = picker.ranges.map((range, i) => `
      <button type="button" class="range-part ${i === picker.activePart ? 'active' : ''}" data-part="${i}">
        <b>${picker.ranges.length > 1 ? `Trip part ${i + 1}` : 'Trip dates'}</b>
        <span>${rangeLabel(range)}</span>
      </button>`).join('');

    document.querySelectorAll('.range-part').forEach(button => {
      button.onclick = () => {
        picker.activePart = Number(button.dataset.part);
        const range = picker.ranges[picker.activePart];
        if (range?.start) setMonthFromISO(range.start);
        renderPicker();
      };
    });

    renderKindPick();
    const count = pickerDayCount();
    const note = $('dateCountNote');
    if (count > 21) {
      note.className = 'date-count-note warning';
      note.innerHTML = `You selected <b>${count} days</b>. That is more than 21 days. You can continue after confirming.`;
    } else if (count) {
      note.className = 'date-count-note note';
      note.textContent = `${count} day${count === 1 ? '' : 's'} selected.`;
    } else {
      note.className = 'date-count-note';
      note.textContent = '';
    }

    const active = picker.ranges[picker.activePart] || {};
    const hint = $('pickerHint');
    const short = d => fmt(d, { day: 'numeric', month: 'short' });
    if (!active.start) {
      hint.className = 'picker-hint step-start';
      hint.innerHTML = `<span class="picker-step">1</span><span id="pickerHintText">${tapWord()} your <b>start</b> date</span>`;
    } else if (!active.end) {
      hint.className = 'picker-hint step-end';
      hint.innerHTML = `<span class="picker-step">2</span><span id="pickerHintText">Now ${tapWord().toLowerCase()} your <b>end</b> date <small>(start: ${short(active.start)})</small></span>`;
    } else {
      hint.className = 'picker-hint step-done';
      hint.innerHTML = `<span class="picker-step">✓</span><span id="pickerHintText"><b>${short(active.start)} – ${short(active.end)}</b> in <b>${CITY_INFO[pickedCity()].name}</b> selected — press Continue, or ${tapWord().toLowerCase()} a date to start over</span>`;
    }
  }

  // "Tap" on a touch screen, "Click" with a mouse (UX review of 10 Dec 2026, finding 7).
  function tapWord() {
    return window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches ? 'Tap' : 'Click';
  }

  function chooseDate(date) {
    if(isPastTripDate(date)){
      $('dateError').textContent='Past dates cannot be selected.';
      return;
    }
    $('dateError').textContent='';
    const range = picker.ranges[picker.activePart] || { start: '', end: '' };
    if (!range.start || range.end) {
      range.start = date;
      range.end = '';
    } else if (date < range.start) {
      range.end = range.start;
      range.start = date;
    } else {
      range.end = date;
    }
    picker.ranges[picker.activePart] = range;
    renderPicker();
  }

  function normalizedRanges() {
    return picker.ranges
      .filter(r => r?.start && r?.end)
      .map(r => ({ start: r.start, end: r.end }))
      .sort((a, b) => a.start.localeCompare(b.start));
  }

  function validatePlan() {
    const city = $('startCity').value;
    if (!['london', 'broadway'].includes(city)) return { error: 'Please choose London or New York.' };
    const expected = picker.split ? 2 : 1;
    const ranges = normalizedRanges();
    if (ranges.length !== expected) {
      return { error: `Please choose both a start and end date for ${picker.split ? 'each trip part' : 'the trip'}.` };
    }
    const today=localTodayISO();
    if(ranges.some(range=>range.start<today||range.end<today)){
      return { error: 'Past dates cannot be selected. Please choose today or a future date.' };
    }
    if (ranges.length === 2 && ranges[1].start <= ranges[0].end) {
      return { error: 'The two trip parts overlap. Please choose two separate date ranges.' };
    }
    return { city, ranges, count: datesForRanges(ranges).length };
  }

  function currentSegments() {
    if (Array.isArray(state.segments) && state.segments.length) {
      return state.segments.filter(r => r?.start && r?.end).slice().sort((a, b) => a.start.localeCompare(b.start));
    }
    return state.start && state.end ? [{ start: state.start, end: state.end }] : [];
  }

  window.tripSegments = currentSegments;
  window.isTripDate = date => currentSegments().some(r => date >= r.start && date <= r.end);

  days = function () {
    return datesForRanges(currentSegments());
  };

  window.selectedDayCount = () => days().length;

  window.tripRangeText = function () {
    const ranges = currentSegments();
    if (!ranges.length) return 'Trip dates';
    const short = d => fmt(d, { day: 'numeric', month: 'short', year: 'numeric' });
    if (ranges.length === 1) return `${short(ranges[0].start)} – ${short(ranges[0].end)}`;
    return ranges.map((r, i) => `Part ${i + 1}: ${short(r.start)} – ${short(r.end)}`).join(' · ');
  };

  renderRange = function () {
    $('rangeLabel').textContent = `${cityLabel()} · ${tripRangeText()}`;
  };

  function searchChunks() {
    const chunks = [];
    for (const range of currentSegments()) {
      let start = range.start;
      while (start <= range.end) {
        const candidate = addDays(start, 20);
        const end = candidate > range.end ? range.end : candidate;
        chunks.push({ start, end });
        start = addDays(end, 1);
      }
    }
    return chunks;
  }

  loadSchedule = async function () {
    const chunks = searchChunks();
    const count = selectedDayCount();
    setLoading(true, `Searching ${cityLabel()} for ${count} selected day${count === 1 ? '' : 's'}…`);
    setStatus('Searching live theatre schedules…');

    try {
      const showsByName = new Map();
      const schedule = {};
      const sources = new Set();
      const oneOffs = {};
      let performanceCount = 0;

      for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        $('loadingText').textContent = `Searching ${cityLabel()} · ${fmt(chunk.start, { day: 'numeric', month: 'short' })} – ${fmt(chunk.end, { day: 'numeric', month: 'short', year: 'numeric' })}${chunks.length > 1 ? ` · block ${i + 1} of ${chunks.length}` : ''}…`;
        // One automatic retry after a server error (the listing sites sometimes fail for a moment);
        // the retry URL differs so no cached copy of the failed answer can be served.
        let response, data;
        for (let attempt = 0; attempt < 2; attempt++) {
          if (attempt) {
            $('loadingText').textContent = `Still searching ${cityLabel()}: the schedule site was slow, trying again…`;
            await new Promise(r => setTimeout(r, 2500));
          }
          response = await fetch(`/api/schedule?city=${encodeURIComponent(state.city)}&start=${chunk.start}&end=${chunk.end}${attempt ? `&retry=${Date.now()}` : ''}`);
          data = await response.json().catch(() => ({}));
          if (response.ok || response.status < 500) break;
        }
        if (!response.ok) throw new Error(data.error || `Schedule service returned ${response.status}`);
        if (!Array.isArray(data.shows) || !data.schedule) throw new Error('Incomplete schedule data');

        for (const show of data.shows) {
          const displayName = typeof cleanShowTitle === 'function' ? cleanShowTitle(show.name) : String(show.name || '');
          const key = displayName.toLowerCase();
          if (key) showsByName.set(key, { ...(showsByName.get(key) || {}), ...show, name: displayName });
        }

        for (const [date, entries] of Object.entries(data.schedule || {})) {
          if (!isTripDate(date)) continue;
          if (!schedule[date]) schedule[date] = [];
          const seen = new Set(schedule[date].map(([name, time]) => `${String(name).toLowerCase()}|${time}`));
          for (const item of Array.isArray(entries) ? entries : []) {
            let [name, time, meta] = item || [];
            if (typeof cleanShowTitle === 'function') name = cleanShowTitle(name);
            const key = `${String(name || '').toLowerCase()}|${time}`;
            if (name && time && !seen.has(key)) {
              seen.add(key);
              // meta (optional): per-performance details from the seller, e.g. {from:"£30", soldOut:true, url}
              schedule[date].push(meta && typeof meta === 'object' ? [name, time, meta] : [name, time]);
              performanceCount++;
            }
          }
        }
        for (const source of data.sources || []) sources.add(source);

        // Concerts (London, from Ticketmaster): a run becomes a normal show of kind "concert" (shown when
        // the visitor ticks "Spectaculars & concerts"); a one-night event goes to the read-only
        // "Also on this day" list and is never a planner card.
        const concerts = data.concerts && typeof data.concerts === 'object' ? data.concerts : null;
        if (concerts) {
          const oneOffNames = new Set();
          for (const show of concerts.shows || []) {
            if (!show || !show.name) continue;
            if (show.oneOff) { oneOffNames.add(show.name); continue; }
            const key = String(show.name).toLowerCase();
            if (!showsByName.has(key)) showsByName.set(key, { ...show, kind: 'concert', sourceTicketUrl: show.ticketUrl || '' });
          }
          const venueOf = new Map((concerts.shows || []).map(s => [s.name, s.venue || '']));
          for (const [date, entries] of Object.entries(concerts.schedule || {})) {
            if (!isTripDate(date)) continue;
            for (const item of Array.isArray(entries) ? entries : []) {
              const [name, time, meta] = item || [];
              if (!name || !time) continue;
              if (oneOffNames.has(name)) {
                const list = oneOffs[date] || (oneOffs[date] = []);
                if (!list.some(x => x.name === name && x.time === time)) list.push({ name, time, venue: venueOf.get(name) || '', from: meta?.from || '', url: meta?.url || '' });
                continue;
              }
              if (!schedule[date]) schedule[date] = [];
              if (schedule[date].some(([n, t]) => n === name && t === time)) continue;
              // Each concert performance already has its tracked Ticketmaster page: seed the planner's
              // Ticketmaster button cache so the card (and the exports) use it without a /api/tm-link call.
              if (meta && meta.url && typeof tmLinks !== 'undefined') try { tmLinks.set([state.city, name, date, time].join('|'), meta.url); } catch (e) {}
              // No price on the card: the day note says prices come from London Box Office, and these are Ticketmaster's.
              schedule[date].push([name, time]);
              performanceCount++;
            }
          }
          if ((concerts.shows || []).length) sources.add('Ticketmaster (concerts)');
        }
      }

      for (const date of days()) if (!schedule[date]) schedule[date] = [];
      state.data[state.city] = { shows: [...showsByName.values()], schedule, oneOffs };
      const musicalCount = [...showsByName.values()].filter(s => (!s.kind || s.kind === 'musical') && (typeof window.mhKindAllowed !== 'function' || window.mhKindAllowed(s.name))).length, extraCount = [...showsByName.values()].filter(s => s.kind && s.kind !== 'musical' && (typeof window.mhKindAllowed !== 'function' || window.mhKindAllowed(s.name))).length;
      // 13 Dec 2026 (UX review, batch A): one plain line instead of "performance slots" and source names.
      const shownCount = musicalCount + extraCount;
      setStatus(`${musicalCount} musical${musicalCount === 1 ? '' : 's'}${extraCount ? ` and ${extraCount} other show${extraCount === 1 ? '' : 's'}` : ''} ${shownCount === 1 ? 'is' : 'are'} playing on your dates · updated just now`, 'ok');
      renderAll();
    } catch (error) {
      console.error(error);
      setStatus(`Live search failed: ${error.message}`, 'error');
      renderAll();
      // Say so where the shows would be, with a retry, instead of leaving the lists blank.
      const box = `<div class="load-failed"><b>We couldn't load the ${state.city === 'london' ? 'West End' : 'Broadway'} schedule just now.</b><span>The ticket listing site didn't answer. This usually clears within a minute.</span><button type="button" class="primary load-retry">Try again</button></div>`;
      for (const id of ['matineeList', 'eveningList']) { const el = $(id); if (el) el.innerHTML = box; }
      document.querySelectorAll('.load-retry').forEach(b => { b.onclick = () => loadSchedule(); });
    } finally {
      setLoading(false);
    }
  };

  renderCalendar = function () {
    $('calendar').innerHTML = '';
    if (!state.start || !state.end) return;
    let cur = new Date(parseISO(state.start).getFullYear(), parseISO(state.start).getMonth(), 1, 12);
    const end = parseISO(state.end);

    while (cur <= end) {
      const y = cur.getFullYear();
      const m = cur.getMonth();
      const section = document.createElement('section');
      section.className = 'month';
      section.innerHTML = `<div class="month-title">${cur.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })} · ${esc(cityLabel())}</div><div class="weekdays">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(x => `<div>${x}</div>`).join('')}</div><div class="month-grid"></div>`;
      const grid = section.querySelector('.month-grid');
      const first = (new Date(y, m, 1, 12).getDay() + 6) % 7;
      const total = new Date(y, m + 1, 0, 12).getDate();
      for (let i = 0; i < first; i++) grid.innerHTML += '<div class="day-cell out"></div>';

      for (let n = 1; n <= total; n++) {
        const date = iso(new Date(y, m, n, 12));
        const inside = isTripDate(date);
        const cell = document.createElement('div');
        cell.className = `day-cell ${inside ? 'inrange' : 'out'}${date === state.active ? ' active' : ''}`;
        cell.innerHTML = `<b>${n}<span class="day-wd">${new Date(y, m, n, 12).toLocaleDateString('en-GB', { weekday: 'short' })}</span></b>`;
        if (inside) {
          const choice = choices()[date] || {};
          cell.innerHTML += calendarChoiceHtml('☀️', choice.matinee) + calendarChoiceHtml('🌙', choice.evening);
          cell.onclick = () => {
            state.active = date;
            showTab('schedule');
            renderDays();
            renderSidebar();
            renderDay();
            renderCalendar();
          };
        }
        grid.appendChild(cell);
      }
      $('calendar').appendChild(section);
      cur = new Date(y, m + 1, 1, 12);
    }
  };

  selectedRows = function () {
    const rows = [];
    for (const date of Object.keys(choices()).sort()) {
      if (!isTripDate(date)) continue;
      for (const session of ['matinee', 'evening']) {
        const choice = choices()[date]?.[session];
        if (!choice) continue;
        const loc = typeof resolveVenueAndAddress === 'function'
          ? resolveVenueAndAddress(choice)
          : { meta: showMeta(choice.name) || {}, venue: choice.venue || '', address: choice.address || '' };
        rows.push({
          city: cityLabel(),
          date: fmt(date),
          session: session === 'matinee' ? 'Matinee / Afternoon' : 'Evening',
          time: choice.time,
          musical: (typeof cleanShowTitle === 'function' ? cleanShowTitle(choice.name) : choice.name) + (typeof partLabel === 'function' && partLabel(choice.name, choice.time, date) ? ' — ' + partLabel(choice.name, choice.time, date) : ''),
          kind: (typeof KIND_LABEL !== 'undefined' && typeof kindOfShow === 'function' && KIND_LABEL[kindOfShow(choice.name)]) || 'Musical',
          venue: loc.venue,
          address: loc.address,
          ticket: choice.ticketUrl || loc.meta?.ticketUrl || '',
          theatre: choice.venueUrl || choice.infoUrl || loc.meta?.venueUrl || loc.meta?.infoUrl || ''
        });
      }
    }
    return rows;
  };

  const originalExportPdf = exportPdf;
  exportPdf = function () {
    return originalExportPdf();
  };

  async function applyPlan(plan) {
    const oldActive = state.active;
    state.city = plan.city;
    state.segments = plan.ranges.map(r => ({ ...r }));
    state.start = state.segments[0].start;
    state.end = state.segments[state.segments.length - 1].end;
    state.active = oldActive && isTripDate(oldActive) ? oldActive : state.segments[0].start;
    $('dateOverlay').classList.add('hidden');
    $('longTripOverlay').classList.add('hidden');
    renderCities();
    renderRange();
    save();
    await loadSchedule();
  }

  // Used by booking-checklist.js to reopen a saved trip (dates are not part of musicalPlannerLive).
  window.mhApplyPlan = applyPlan;
  // Starting over (show-helper.js, 17 Dec 2026): forget the trip's dates here too, so the planner has no
  // trip and this window opens empty next time.
  window.mhForgetTrip = function () {
    state.start = '';
    state.end = '';
    state.segments = [];
    state.active = '';
    picker = { month: null, activePart: 0, ranges: [{ start: '', end: '' }], split: false };
    pendingPlan = null;
    longFromHome = false;
    setMonthFromISO(localTodayISO());
    $('dateError').textContent = '';
    $('savedNotice').classList.add('hidden');
    renderPicker();
  };
  // The opening screen's own calendar (15 Dec 2026, start screen "D"): the city and dates are chosen
  // there, so the planner starts without this dialog. Same checks as Continue (past dates, long trips);
  // if the dates don't pass, this dialog opens with them filled in and says why.
  window.mhStartPlan = async function (city, start, end) {
    citySelect.value = CITY_INFO[city] ? city : 'london';
    picker.ranges = [{ start, end }];
    picker.split = false;
    picker.activePart = 0;
    setMonthFromISO(start);
    renderPicker();
    const plan = validatePlan();
    if (plan.error) {
      $('dateError').textContent = plan.error;
      $('dateOverlay').classList.remove('hidden');
      return;
    }
    // A trip over 21 days asks first; "Go back and edit" then returns to the opening screen,
    // where the chosen days are still marked.
    longFromHome = plan.count > 21;
    return startPlanning();
  };
  let longFromHome = false;

  startPlanning = async function () {
    $('dateError').textContent = '';
    const plan = validatePlan();
    if (plan.error) {
      $('dateError').textContent = plan.error;
      return;
    }
    if (plan.count > 21) {
      pendingPlan = plan;
      $('longTripText').innerHTML = `You selected <b>${plan.count} days</b>, which is more than 21. Are you sure you want to search this entire selection?`;
      $('longTripOverlay').classList.remove('hidden');
      return;
    }
    await applyPlan(plan);
  };

  function openPickerFromState() {
    $('startCity').value = state.city;
    const ranges = currentSegments();
    // Split trips are no longer offered (removed 2026-09-19): an older two-part trip reopens as one continuous range.
    picker.ranges = ranges.length ? [{ start: ranges[0].start, end: ranges[ranges.length - 1].end }] : [{ start: '', end: '' }];
    picker.split = false;
    picker.activePart = 0;
    const today=localTodayISO();
    const firstUsable=picker.ranges.find(range=>range?.end>=today);
    const initialMonth=firstUsable?.start&&firstUsable.start>=today?firstUsable.start:today;
    setMonthFromISO(initialMonth);
    $('dateError').textContent = '';
    renderPicker();
    $('dateOverlay').classList.remove('hidden');
  }

  // "Chose dates" is counted here, and only when the dates pass (25 Dec 2026): static/events.js used to
  // count every press of Continue, also one with no dates chosen.
  $('continueBtn').onclick = () => {
    if (!validatePlan().error) { try { window.mtpTrack && window.mtpTrack('dates_chosen'); } catch {} }
    return startPlanning();
  };
  $('changeDatesBtn').onclick = openPickerFromState;
  $('pickerPrev').onclick = () => {
    const m = monthDate();
    picker.month = new Date(m.getFullYear(), m.getMonth() - 1, 1, 12);
    renderPicker();
  };
  $('pickerNext').onclick = () => {
    const m = monthDate();
    picker.month = new Date(m.getFullYear(), m.getMonth() + 1, 1, 12);
    renderPicker();
  };
  $('longTripEdit').onclick = () => {
    $('longTripOverlay').classList.add('hidden');
    pendingPlan = null;
    if (longFromHome) { longFromHome = false; location.hash = '#/start'; }
  };
  $('longTripContinue').onclick = async () => {
    const plan = pendingPlan;
    pendingPlan = null;
    longFromHome = false;
    if (plan) await applyPlan(plan);
  };

  // Startup notice: selections saved by a previous visit can be kept or wiped before planning.
  function showSavedNotice() {
    if (typeof savedSelectionSummary !== 'function') return;
    const { shows, hidden } = savedSelectionSummary();
    if (!shows && !hidden) return;
    const parts = [];
    if (shows) parts.push(`<b>${shows} chosen performance${shows === 1 ? '' : 's'}</b>`);
    if (hidden) parts.push(`<b>${hidden} unticked musical${hidden === 1 ? '' : 's'}</b>`);
    $('savedNoticeText').innerHTML = `This browser still has ${parts.join(' and ')} from a previous visit. Keep them, or start fresh?`;
    $('savedNotice').classList.remove('hidden', 'cleared');
    $('savedKeep').classList.remove('hidden');
    $('savedClear').classList.remove('hidden');
  }
  $('savedKeep').onclick = () => $('savedNotice').classList.add('hidden');
  // "Start fresh" starts over: the start screen with no dates and nothing saved (17 Dec 2026, Yuval).
  $('savedClear').onclick = () => {
    if (typeof window.mhStartOver === 'function') return window.mhStartOver();
    clearAllSelections();
    $('savedNoticeText').textContent = 'Previous selections cleared. You are starting fresh.';
    $('savedNotice').classList.add('cleared');
    $('savedKeep').classList.add('hidden');
    $('savedClear').classList.add('hidden');
  };

  $('startCity').value = state.city;
  setMonthFromISO(iso(new Date()));
  renderPicker();
  syncCityUI();
  renderCities();
  showSavedNotice();

  // Shared itinerary import: /?plan=CODE copies a saved plan (from /plan/CODE) into this browser and opens it.
  (async function importSharedPlan() {
    const code = new URLSearchParams(location.search).get('plan');
    if (!code || !/^[a-z0-9]{4,12}$/i.test(code)) return;
    history.replaceState(null, '', location.pathname);
    $('savedNotice').classList.add('hidden');
    setLoading(true, 'Loading the shared plan…');
    try {
      const r = await fetch(`/api/plan?code=${encodeURIComponent(code.toLowerCase())}`);
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data.plan) throw new Error(data.error || `Plan service returned ${r.status}`);
      const plan = data.plan;
      if (!['london', 'broadway'].includes(plan.city) || !Array.isArray(plan.ranges) || !plan.ranges.length) throw new Error('Plan is incomplete');
      state.choices[plan.city] = { ...(state.choices[plan.city] || {}), ...plan.choices };
      state.excluded[plan.city] = new Set();
      $('startCity').value = plan.city;
      await applyPlan({ city: plan.city, ranges: plan.ranges.map(r => ({ start: r.start, end: r.end })) });
      setStatus(`Shared plan loaded: ${data.title || plan.city}. It is now saved in this browser and you can change or export it.`, 'ok');
    } catch (e) {
      console.error(e);
      setLoading(false);
      setStatus(`Could not load the shared plan: ${e.message}`, 'error');
    }
  })();
})();
