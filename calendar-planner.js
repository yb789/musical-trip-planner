// Calendar-first planning (2026-10-31, requested by Yuval).
// After choosing dates the planner opens on a calendar of the trip: every day has a Matinee and an
// Evening slot, plus a Morning slot (starts before 12:00), an Early evening slot (17:00-18:29, added
// 2026-11-06 for short shows such as Oh, Mary! that make three-show days possible) or a Late slot
// (from 21:30) on days that have such performances. Pressing a slot opens a pop-up with the shows playing then; choosing one
// fills the slot. Shows already in the plan elsewhere are marked in the lists (pop-up and day view),
// and choosing one again asks for confirmation (the existing duplicate dialog). The show filter sits
// at the top of the planner and covers the whole trip; "Change dates" is in the planner header.
// The day-by-day tab (second) shows one day's slots the same way (10 Dec 2026). Inlined by patch-calendar-planner.mjs (last).
(function(){
  const $=id=>document.getElementById(id);
  const SLOT_INFO={
    morning:{icon:'🌅',label:'Morning',hint:'Starts before 12:00'},
    matinee:{icon:'☀️',label:'Matinee',hint:'Starts 12:00 – 16:59'},
    early:{icon:'🌇',label:'Early evening',hint:'Starts 17:00 – 18:29'},
    evening:{icon:'🌙',label:'Evening',hint:'Starts 18:30 – 21:29'},
    late:{icon:'🌌',label:'Late',hint:'Starts 21:30 or later'}
  };
  const shortDay=d=>fmt(d,{weekday:'short',day:'numeric',month:'short'});
  let open=null; // {date, slot} of the pop-up

  // ---- Tight timing (2026-10-31, Yuval) ----
  // Two chosen shows on one day are "tight" when the later one starts less than TRAVEL minutes
  // after the earlier one is expected to end (different theatres), and "overlapping" when it starts
  // before that. End = start + guide running time (per part for two-part shows; 2h30 if unknown).
  const TRAVEL=30;
  const hhmm=m=>`${String(Math.floor(m/60)%24).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;
  const vkey=v=>String(v||'').toLowerCase().replace(/[^a-z0-9]/g,'').replace(/theatre|theater/g,'');
  function runOf(name,time,date){
    const g=typeof guideFor==='function'?guideFor(name):null,r=g&&g.runtime;
    const part=typeof partLabel==='function'?partLabel(name,time,date):'';
    const m=window.mhIcs&&window.mhIcs.runtimeMinutes?window.mhIcs.runtimeMinutes(r,part):150;
    return {mins:m||150,est:!r};
  }
  function venueFor(name,c){
    if(c&&c.venue)return c.venue;
    const g=typeof guideFor==='function'?guideFor(name):null;
    return (g&&g.venue)||((typeof showMeta==='function'&&showMeta(name).venue)||'');
  }
  // Clashes between a show at `time` and the other choices of `date` (skipKey = the slot it would replace).
  function clashes(date,name,time,skipKey){
    const ch=choices()[date]||{},out=[],me={name,time,venue:venueFor(name),run:runOf(name,time,date)};
    for(const k of MH_SESSIONS){
      if(k===skipKey)continue;
      const c=ch[k];if(!c||(c.name===name&&c.time===time))continue;
      const other={name:c.name,time:c.time,venue:venueFor(c.name,c),run:runOf(c.name,c.time,date)};
      const [first,second]=mins(other.time)<=mins(me.time)?[other,me]:[me,other];
      const end=mins(first.time)+first.run.mins,gap=mins(second.time)-end;
      const same=!!first.venue&&vkey(first.venue)===vkey(second.venue);
      if(gap<0||(!same&&gap<TRAVEL))out.push({first,second,end,gap,overlap:gap<0,same});
    }
    return out;
  }
  function clashText(x,html=true){
    const b=v=>html?`<b>${esc(cleanShowTitle(v))}</b>`:cleanShowTitle(v),e=v=>html?esc(v):v;
    const est=x.first.run.est?' (estimated; its running time is not listed)':'';
    if(x.overlap)return `${b(x.first.name)} (${e(x.first.time)}) ends at about ${hhmm(x.end)}${est}, but ${b(x.second.name)} starts at ${e(x.second.time)}: the times overlap by ${-x.gap} minutes.`;
    return `${b(x.first.name)} (${e(x.first.time)}) ends at about ${hhmm(x.end)}${est}, and ${b(x.second.name)} starts at ${e(x.second.time)}${x.second.venue?` at ${e(x.second.venue)}`:''}: only ${x.gap} minutes to leave one theatre and reach the other.`;
  }
  function ensureTight(){
    let o=$('tightOverlay');if(o)return o;
    o=document.createElement('div');o.id='tightOverlay';o.className='overlay hidden';
    o.setAttribute('role','alertdialog');o.setAttribute('aria-modal','true');o.setAttribute('aria-labelledby','tightTitle');
    o.innerHTML='<div class="modal"><h2 id="tightTitle">⚠ Tight timing</h2><div id="tightText"></div><p class="small">End times are estimates from published running times. Curtain calls, exit queues and getting across town can take longer, so leave at least '+TRAVEL+' minutes between theatres.</p><div class="actions"><button type="button" id="tightNo">Pick another show</button><button type="button" id="tightYes" class="primary">Choose anyway</button></div></div>';
    document.body.appendChild(o);
    return o;
  }
  let tightOk=false;
  function askTight(name,time,list){
    const o=ensureTight();
    $('tightTitle').textContent=list.some(x=>x.overlap)?'⚠ These shows overlap':'⚠ Tight timing';
    $('tightText').innerHTML=list.map(x=>`<p>${clashText(x)}</p>`).join('');
    o.classList.remove('hidden');
    $('tightNo').onclick=()=>{o.classList.add('hidden')};
    $('tightYes').onclick=()=>{o.classList.add('hidden');tightOk=true;commitChoice(name,time)};
    $('tightNo').focus({preventScroll:true});
  }
  // Notes on the cards of a list: which start times would be tight with the day's other choices.
  function markTight(container,date){
    if(!container)return;
    container.querySelectorAll('.show-card').forEach(card=>{
      card.querySelectorAll('.pc-tight').forEach(n=>n.remove());
      const t=card.querySelector('.show-title[data-show]');if(!t)return;
      const notes=[];
      card.querySelectorAll('.pick:not(.selected)').forEach(b=>{
        for(const x of clashes(date,b.dataset.name,b.dataset.time,sessionOf(b.dataset.time))){
          const other=x.first.name===b.dataset.name&&x.first.time===b.dataset.time?x.second:x.first;
          const n=`${x.overlap?'Overlaps':'Tight with'} ${cleanShowTitle(other.name)} ${other.time}`+(x.overlap?'':` (${x.gap} min)`);
          if(!notes.includes(n))notes.push(n);
        }
      });
      if(notes.length)(card.querySelector('.show-venue')||t).insertAdjacentHTML('afterend',`<div class="pc-tight">⚠ ${esc(notes.join(' · '))}</div>`);
    });
  }

  function entriesFor(date){
    const ex=state.excluded[state.city]||new Set();
    return ((current()&&current().schedule[date])||[])
      .filter(([n])=>!ex.has(n)&&kindAllowed(n))
      .sort((a,b)=>mins(a[1])-mins(b[1])||a[0].localeCompare(b[0]));
  }
  // The slot a saved choice sits in: its key (older plans keep 11:00 shows under "matinee").
  function slotsForDay(date,list){
    const ch=choices()[date]||{},out=[];
    for(const k of MH_SESSIONS){
      const n=list.filter(e=>sessionOf(e[1])===k).length;
      if(k==='matinee'||k==='evening'||n||ch[k])out.push({k,n,c:ch[k]});
    }
    return out;
  }
  // Every place a show is in the plan (trip dates only).
  function inPlan(name){
    const out=[],all=choices()||{};
    for(const d of Object.keys(all).sort()){
      if(d<state.start||d>state.end)continue;
      for(const k of MH_SESSIONS){const c=all[d]&&all[d][k];if(c&&c.name===name)out.push({d,k,c})}
    }
    return out;
  }
  // "Find a show" (planner-find.js) marks the slots where the shows searched for play with a coloured
  // dot, and a tap on such a slot puts the show there (10 Dec 2026, Yuval).
  const dots=(date,k,c)=>{try{return typeof window.mhSearchDots==='function'?window.mhSearchDots(date,k,c):''}catch(e){console.error(e);return ''}};
  const searchTap=(date,k)=>{try{return typeof window.mhSearchTap==='function'&&window.mhSearchTap(date,k)}catch(e){console.error(e);return false}};
  function slotHtml(date,s){
    const i=SLOT_INFO[s.k],lbl=`<span class="pc-slot-lbl">${i.icon} ${i.label}</span>`;
    // Matinee and evening are the main slots and get bigger boxes; morning, early evening and
    // late are compact extras (2026-11-08, Yuval).
    const size=(s.k==='matinee'||s.k==='evening')?' pc-main':' pc-minor';
    if(s.c){
      const booked=s.c.booked||s.c.bookingReference;
      const cl=clashes(date,s.c.name,s.c.time,s.k);
      const warn=cl.length?`<span class="pc-slot-warn" title="${esc(cl.map(x=>clashText(x,false)).join(' '))}">⚠ ${cl.some(x=>x.overlap)?'Overlaps another show':'Tight timing'}</span>`:'';
      return `<button type="button" class="pc-slot${size} filled${cl.length?' tight':''}" data-date="${date}" data-slot="${s.k}" data-kind="${esc(s.c.kind||kindOfShow(s.c.name))}" title="Change or remove the ${i.label.toLowerCase()} show">${dots(date,s.k,s.c)}${lbl}<b class="pc-slot-show">${esc(cleanShowTitle(s.c.name))}</b><span class="pc-slot-time">${esc(s.c.time)}${partLabel(s.c.name,s.c.time,date)?' · '+partLabel(s.c.name,s.c.time,date):''}${booked?' · <span class="pc-booked">✓ Booked</span>':''}</span>${warn}</button>`;
    }
    if(!s.n)return `<div class="pc-slot${size} none" data-slot="${s.k}">${lbl}<span class="pc-slot-add">No ${i.label.toLowerCase()} shows</span></div>`;
    return `<button type="button" class="pc-slot${size} empty" data-date="${date}" data-slot="${s.k}" title="See the ${s.n} ${i.label.toLowerCase()} show${s.n===1?'':'s'}">${dots(date,s.k,null)}${lbl}<span class="pc-slot-add">+ Choose · ${s.n} show${s.n===1?'':'s'}</span></button>`;
  }

  // Christmas & New Year day pages (29 Nov 2026, marketing plan): a trip day that is one of the
  // holidays links to that day's page (every show that day, matinee and evening, with finish times).
  // The pages always show the next occurrence of the holiday, so only link a date within the coming
  // year. New York has no Boxing Day page; the planner calls New York "broadway".
  const HOLIDAYS={'12-24':['christmas-eve','Christmas Eve'],'12-25':['christmas-day','Christmas Day'],'12-26':['boxing-day','Boxing Day'],'12-31':['new-years-eve',"New Year's Eve"],'01-01':['new-years-day',"New Year's Day"]};
  function holidayLink(d){
    const h=HOLIDAYS[d.slice(5)];if(!h)return '';
    const city=state.city==='london'?'london':'new-york';
    if(city==='new-york'&&h[0]==='boxing-day')return '';
    const today=new Date(),iso=`${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
    if(d<iso||d>addDays(iso,364))return '';
    return `<a class="pc-holiday" href="/${city}/${h[0]}/" target="_blank" rel="noopener" title="Every ${city==='london'?'West End':'Broadway'} show on ${esc(h[1])}, with finish times (opens in a new tab)">🎄 ${esc(h[1])}: every show that day ↗</a>`;
  }

  function renderPlanCal(){
    const host=$('planCal');if(!host)return;
    const head=$('pcTrip');
    if(!state.start||!state.end){host.innerHTML='';if(head)head.textContent='No dates chosen yet';return}
    if(head)head.textContent=`${state.city==='london'?'London · West End':'New York · Broadway'} · ${fmt(state.start,{weekday:'short',day:'numeric',month:'short'})} – ${fmt(state.end,{weekday:'short',day:'numeric',month:'short',year:'numeric'})}`;
    const trip=days();if(!trip.length){host.innerHTML='';return}
    // Whole weeks, Monday to Sunday, covering the trip.
    let d=trip[0];while(parseISO(d).getDay()!==1)d=addDays(d,-1);
    let last=trip[trip.length-1];while(parseISO(last).getDay()!==0)last=addDays(last,1);
    const loaded=!!(current()&&current().schedule&&Object.keys(current().schedule).length);
    let html=`<div class="pc-weekdays">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(x=>`<div>${x}</div>`).join('')}</div><div class="pc-grid">`;
    for(let g=0;d<=last&&g<70;g++,d=addDays(d,1)){
      const x=parseISO(d),inTrip=d>=state.start&&d<=state.end;
      const num=`<div class="pc-date"><span class="pc-wd">${x.toLocaleDateString('en-GB',{weekday:'short'})}</span> <b>${x.getDate()}</b>${x.getDate()===1||d===trip[0]?` <span class="pc-mon">${x.toLocaleDateString('en-GB',{month:'short'})}</span>`:''}</div>`;
      if(!inTrip){html+=`<div class="pc-day out">${num}</div>`;continue}
      const list=entriesFor(d),any=(current().schedule[d]||[]).length;
      let body;
      if(!loaded)body='<div class="pc-empty-day">Loading…</div>';
      else if(!any)body='<div class="pc-empty-day">No performances listed</div>';
      else body=slotsForDay(d,list).map(s=>slotHtml(d,s)).join('');
      const filled=MH_SESSIONS.some(k=>(choices()[d]||{})[k]);
      html+=`<div class="pc-day${filled?' has-show':''}${d===state.active?' active':''}" data-date="${d}">${num}<div class="pc-slots">${body}</div>${holidayLink(d)}</div>`;
    }
    html+='</div>';
    host.innerHTML=html;
    host.querySelectorAll('button.pc-slot').forEach(b=>b.onclick=()=>{if(!searchTap(b.dataset.date,b.dataset.slot))openSlot(b.dataset.date,b.dataset.slot)});
  }

  // Marks every card whose show is already in the plan somewhere else.
  function markInPlan(container,date){
    if(!container)return;
    container.querySelectorAll('.show-card').forEach(card=>{
      const t=card.querySelector('.show-title[data-show]');if(!t)return;
      const times=[...card.querySelectorAll('.pick')].map(b=>b.dataset.time);
      const where=inPlan(t.dataset.show).filter(p=>!(p.d===date&&times.includes(p.c.time)));
      card.querySelectorAll('.pc-inplan').forEach(n=>n.remove());
      card.classList.toggle('pc-in-plan',where.length>0);
      if(!where.length)return;
      const txt=where.slice(0,3).map(p=>`${shortDay(p.d)} · ${SLOT_INFO[p.k].label} ${esc(p.c.time)}`).join('; ')+(where.length>3?` and ${where.length-3} more`:'');
      const box=card.querySelector('.show-venue')||t;
      box.insertAdjacentHTML('afterend',`<div class="pc-inplan">★ Already in your plan: ${txt}</div>`);
    });
  }

  // The shows of one slot of one day, as cards (the pop-up and the day-by-day view share it).
  // removeId: id of the "Remove it" button for a saved choice the show filter now hides.
  function slotListHtml(date,slot,removeId){
    const i=SLOT_INFO[slot];
    const list=entriesFor(date).filter(e=>sessionOf(e[1])===slot);
    const ch=choices()[date]||{};
    // A saved choice under this key that the filter now hides still needs a way to remove it.
    let extra='';
    if(ch[slot]&&!list.some(e=>e[0]===ch[slot].name&&e[1]===ch[slot].time))
      extra=`<div class="pc-hidden-choice">Your choice <b>${esc(cleanShowTitle(ch[slot].name))}</b> · ${esc(ch[slot].time)} is hidden by the show filter. <button type="button" class="danger" id="${removeId}">Remove it</button></div>`;
    return extra+(list.length?cards(list):`<div class="empty">No ${i.label.toLowerCase()} performances on this day for the shows you kept.</div>`);
  }
  // ---- Search inside a slot's list (30 Dec 2026, Yuval) ----
  // The list of one slot (the pop-up, p = 'pc', and the day-by-day list, p = 'dbd') has its own box:
  // typing keeps only the shows whose name matches. A show that isn't in this slot is never a dead end:
  // the answer names the slots of the trip where it plays (a tap opens that slot with the show in it),
  // brings it back when the filter hides it, or says that it isn't on these dates. The matching and the
  // last answers are those of "Find a show on your dates" (planner-find.js, window.mhPlannerFind).
  let query='',askNo=0;
  const finder=()=>window.mhPlannerFind;
  const finePointer=()=>{try{return matchMedia('(hover:hover) and (pointer:fine)').matches}catch(e){return false}};
  const searchHtml=p=>`<div class="sl-field"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg><input id="${p}Search" class="sl-input" type="search" aria-label="Find a show in this list" placeholder="Find a show in this list…" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search" maxlength="60"><button type="button" id="${p}SearchClear" class="sl-clear" aria-label="Clear the search">Clear</button></div>`;
  // Every performance of the trip, whatever its type or the filter: name -> [{d,t,k}]
  function tripPerfs(){
    const m=new Map(),sch=(current()&&current().schedule)||{};
    for(const d of days())for(const [n,t] of (sch[d]||[])){if(!m.has(n))m.set(n,[]);m.get(n).push({d,t,k:sessionOf(t)})}
    return m;
  }
  function namesLike(text,names){
    const one=text.trim().toLowerCase();
    // One letter: the shows with a word that starts with it (the shared matching needs two).
    if(/^[a-z0-9]$/.test(one))return [...names].filter(n=>cleanShowTitle(n).toLowerCase().normalize('NFKD').split(/[^a-z0-9]+/).some(w=>w.startsWith(one)));
    return finder().match(text,names).map(h=>h.name);
  }
  // Where else a show plays: this day first, then the rest of the trip.
  function elsewhereHtml(name,perfs,date,slot){
    const seen=new Map();
    for(const x of perfs){const key=x.d+'|'+x.k;if(!seen.has(key))seen.set(key,{...x,ts:[]});seen.get(key).ts.push(x.t)}
    const all=[...seen.values()].sort((a,b)=>(b.d===date)-(a.d===date)||a.d.localeCompare(b.d)||mins(a.t)-mins(b.t)),MAX=6;
    return `<div class="pf-msg"><b translate="no">${esc(cleanShowTitle(name))}</b> isn't in this list, but it plays on your trip. Tap a time to go there:<div class="sl-slots">${all.slice(0,MAX).map(x=>`<button type="button" class="sl-go" data-date="${x.d}" data-slot="${x.k}">${SLOT_INFO[x.k].icon} ${x.d===date?'Same day':esc(shortDay(x.d))} · ${SLOT_INFO[x.k].label} ${esc(x.ts.sort((a,b)=>mins(a)-mins(b)).join(', '))}</button>`).join('')}</div>${all.length>MAX?`<div class="small">and ${all.length-MAX} more on your trip</div>`:''}</div>`;
  }
  // In this slot, but the planner's filter hides it: one button brings it back.
  function hiddenHtml(name){
    const t=`<b translate="no">${esc(cleanShowTitle(name))}</b>`;
    if(!kindAllowed(name)){
      const b=typeof window.mhKindBoxFor==='function'?window.mhKindBoxFor(name):null;
      return `<div class="pf-msg">${t} plays then, but ${b?`“${esc(b.label)}” is`:'this type of show is'} switched off in your planner.${b?`<div class="sl-slots"><button type="button" class="sl-kind" data-kind="${esc(b.id)}">Show ${esc(b.label)}</button></div>`:''}</div>`;
    }
    return `<div class="pf-msg">${t} plays then, but you unticked it in the filter.<div class="sl-slots"><button type="button" class="sl-tick" data-name="${esc(name)}">Tick it back</button></div></div>`;
  }
  function applySearch(p,date,slot){
    const list=$(p+'List'),input=$(p+'Search'),msg=$(p+'Msg'),status=$(p+'SearchStatus');
    if(!list||!input||!msg)return;
    // While searching, the line that explains the slot makes room for the results (small phones).
    const hint=p==='pc'?$('pcModalHint'):$('dbd').querySelector('.dbd-hint');
    if(hint)hint.hidden=!!query.trim();
    const mine=++askNo,cards=[...list.querySelectorAll('.show-card')],text=finder()?query:'';
    const say=(html,said)=>{msg.innerHTML=html;msg.hidden=!html;status.textContent=said};
    if(finder())finder().stopCount();
    if(!text.trim()){cards.forEach(c=>{c.hidden=false});list.classList.remove('sl-none');say('','');return}
    const trip=tripPerfs(),hits=namesLike(text,trip.keys()),keep=new Set(hits);
    let n=0;
    cards.forEach(c=>{const t=c.querySelector('.show-title[data-show]'),on=!!t&&keep.has(t.dataset.show);c.hidden=!on;if(on)n++});
    list.classList.toggle('sl-none',!n);
    if(n){say('',`${n} show${n===1?'':'s'} in this list`);return}
    if(hits.length){
      say(hits.slice(0,3).map(name=>{const perfs=trip.get(name);return perfs.some(x=>x.d===date&&x.k===slot)?hiddenHtml(name):elsewhereHtml(name,perfs,date,slot)}).join(''),'Not in this list');
      return;
    }
    finder().outside(text,p+'Dates').then(o=>{
      if(mine!==askNo)return;
      say(o.html||`<div class="pf-msg">No show called “${esc(text.trim())}” on your dates or in our guide. Check the spelling, or clear the search to see the whole list.</div>`,o.status);
      if(o.unknown)finder().countNone(text);
      const b=$(p+'Dates');if(b)b.onclick=()=>{closeSlot();const c=$('changeDatesBtn');if(c)c.click()};
    },()=>{});
  }
  function bindSearch(p,where){
    const input=$(p+'Search'),msg=$(p+'Msg'),list=$(p+'List');
    const run=()=>{const w=where();if(w)applySearch(p,w.date,w.slot)};
    // The box and its first results stay at the top of the screen, above a phone's keyboard.
    const toTop=()=>{
      if(p==='pc'){$('pcOverlay').scrollTop=0;return}
      const box=$('dbd');if(box&&(box.getBoundingClientRect().top<0||!finePointer()))box.scrollIntoView({block:'start'});
    };
    const room=()=>{if(p==='dbd')$('dbd').classList.toggle('sl-searching',!!query||document.activeElement===input)};
    input.value=query;
    input.addEventListener('input',()=>{query=input.value;room();run();toTop()});
    input.addEventListener('focus',()=>{room();if(p==='dbd'&&!finePointer())toTop()});
    input.addEventListener('blur',room);
    input.addEventListener('keydown',e=>{
      if(e.key==='Enter'){
        e.preventDefault();
        const b=[...list.querySelectorAll('.show-card:not([hidden]) .pick')][0]||msg.querySelector('button');
        if(finePointer()&&query.trim()&&b)b.focus();else input.blur(); // on a phone: put the keyboard away
      }else if(e.key==='Escape'&&input.value){e.preventDefault();e.stopPropagation();$(p+'SearchClear').click()}
    });
    $(p+'SearchClear').onclick=()=>{input.value='';query='';run();input.focus({preventScroll:true});toTop()};
    msg.addEventListener('click',e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.classList.contains('sl-go')){
        if(p==='pc')openSlot(b.dataset.date,b.dataset.slot,query);
        else{const q=query;state.active=b.dataset.date;try{renderDays()}catch(x){}openDbdSlot(b.dataset.slot,q)}
      }else if(b.classList.contains('sl-kind')){
        if(typeof window.mhSetKind==='function')window.mhSetKind(b.dataset.kind,true);
        renderDay();
      }else if(b.classList.contains('sl-tick')){
        state.excluded[state.city].delete(b.dataset.name);
        save();renderSidebar();renderDay();
      }
    });
    // A show chosen after a search is counted like one found with the box above the calendar.
    list.addEventListener('click',e=>{
      const b=e.target.closest('.pick:not(.selected)');
      if(b&&query.trim())try{if(window.mtpTrack)window.mtpTrack('show_search',{show:cleanShowTitle(b.dataset.name)})}catch(x){}
    },true);
  }
  // Room under the pop-up's list for a phone's keyboard, so its last show can be scrolled above it.
  if(window.visualViewport){
    const vv=window.visualViewport,fit=()=>{const h=Math.round(window.innerHeight-vv.height*vv.scale);$('pcOverlay').style.setProperty('--kb',(h>80?h:0)+'px')};
    vv.addEventListener('resize',fit);
  }

  function renderPopupList(){
    if(!open)return;
    const {date,slot}=open,i=SLOT_INFO[slot];
    $('pcModalDate').textContent=fmt(date);
    $('pcModalTitle').textContent=`${i.icon} ${i.label}`;
    $('pcModalHint').textContent=i.hint+'. Choose one show for this slot; a show already in your plan is marked ★.';
    if($('pcSearch').value!==query)$('pcSearch').value=query;
    $('pcList').innerHTML=slotListHtml(date,slot,'pcRemoveHidden');
    const rm=$('pcRemoveHidden');if(rm)rm.onclick=()=>{deselectChoice(slot)};
    applySearch('pc',date,slot);
  }

  // ---- Day by day = one day of the calendar (10 Dec 2026, Yuval) ----
  // The day-by-day tab shows the chosen day's slots, exactly as the calendar draws them. Pressing a
  // slot shows that slot's shows in place, with "All slots" to go back; choosing a show goes back to
  // the slots. The old Matinee / Evening lists stay in the page (other code fills and reads them)
  // but are hidden.
  let dbd=null; // {date, slot} of the slot list open in the day-by-day view
  function ensureDbd(){
    let box=$('dbd');if(box)return box;
    const view=$('scheduleView'),sessions=view&&view.querySelector('.sessions');if(!sessions)return null;
    box=document.createElement('div');box.id='dbd';box.className='dbd';
    sessions.before(box);
    view.classList.add('dbd-mode');
    return box;
  }
  function renderDbd(){
    const box=ensureDbd();if(!box)return;
    const date=state.active,sub=$('scheduleView').querySelector('.day-head .small');
    if(dbd&&dbd.date!==date)dbd=null;
    // Drawn only while the tab is open, so the calendar's slot buttons are the only ones in the page.
    if(!date||!state.start||!current()||!$('scheduleView').classList.contains('active')){box.innerHTML='';return}
    if(!dbd){
      delete box.dataset.open;box.classList.remove('sl-searching');
      if(sub)sub.textContent='Press a slot to see the shows playing then';
      const loaded=!!(current().schedule&&Object.keys(current().schedule).length),any=(current().schedule[date]||[]).length;
      let body;
      if(!loaded)body='<div class="pc-empty-day">Loading…</div>';
      else if(!any)body='<div class="pc-empty-day">No performances listed on this day</div>';
      else body=slotsForDay(date,entriesFor(date)).map(s=>slotHtml(date,s)).join('');
      box.innerHTML=`<div class="dbd-slots">${body}</div>${holidayLink(date)}`;
      box.querySelectorAll('button.pc-slot').forEach(b=>b.onclick=()=>{if(!searchTap(date,b.dataset.slot))openDbdSlot(b.dataset.slot)});
      return;
    }
    const {slot}=dbd,i=SLOT_INFO[slot],key=date+'|'+slot;
    if(sub)sub.textContent='Choose one show for this slot';
    // The head is drawn once per slot, so a redraw while someone types keeps the box and its keyboard.
    if(box.dataset.open!==key||!$('dbdList')){
      box.innerHTML=`<div class="dbd-list-head"><button type="button" id="dbdBack" class="dbd-back" aria-label="Back to all slots of this day">← All slots</button><h3 id="dbdTitle">${i.icon} ${i.label}</h3>${searchHtml('dbd')}</div><div class="small dbd-hint">${esc(i.hint)}. A show already in your plan is marked ★.</div><div id="dbdMsg" class="sl-msg" hidden></div><div id="dbdSearchStatus" class="pf-sr" role="status" aria-live="polite"></div><div id="dbdList"></div>`;
      box.dataset.open=key;
      $('dbdBack').onclick=closeDbdSlot;
      bindSearch('dbd',()=>dbd);
    }
    $('dbdList').innerHTML=slotListHtml(date,slot,'dbdRemoveHidden');
    const rm=$('dbdRemoveHidden');if(rm)rm.onclick=()=>{deselectChoice(slot)};
    applySearch('dbd',date,slot);
  }
  function dbdScroll(){
    const v=$('scheduleView'),h=v&&v.querySelector('.day-head');
    if(h&&h.getBoundingClientRect().top<0)h.scrollIntoView({block:'start'});
  }
  function openDbdSlot(slot,q){
    dbd={date:state.active,slot};query=q||'';
    const old=$('dbd');if(old)delete old.dataset.open;
    renderDay();
    dbdScroll();
    // With a mouse the box is ready to type in; on a phone it would open the keyboard over the list.
    const b=$(finePointer()?'dbdSearch':'dbdBack');if(b)b.focus({preventScroll:true});
  }
  function closeDbdSlot(){
    if(!dbd)return;
    const was=dbd;dbd=null;query='';
    renderDay();
    dbdScroll();
    const b=document.querySelector(`#dbd .pc-slot[data-slot="${was.slot}"]`);
    if(b){b.focus({preventScroll:true});b.classList.add('pc-flash');setTimeout(()=>b.classList.remove('pc-flash'),1200)}
  }
  function openSlot(date,slot,q){
    open={date,slot};query=q||'';
    state.active=date;
    $('pcOverlay').classList.remove('hidden');
    document.body.classList.add('pc-modal-open');
    try{renderDays()}catch(e){}
    renderDay(); // renders the pop-up list first, then binds Choose buttons and decorations
    $('pcOverlay').scrollTop=0;
    // With a mouse the box is ready to type in; on a phone it would open the keyboard over the list.
    $(finePointer()?'pcSearch':'pcClose').focus({preventScroll:true});
  }
  function closeSlot(){
    if(!open)return;
    const was=open;open=null;query='';$('pcSearch').blur();
    $('pcOverlay').classList.add('hidden');
    document.body.classList.remove('pc-modal-open');
    $('pcList').innerHTML='';
    const b=document.querySelector(`.pc-slot[data-date="${was.date}"][data-slot="${was.slot}"]`);
    if(b){b.classList.add('pc-flash');setTimeout(()=>b.classList.remove('pc-flash'),1200)}
  }

  // ---- hooks into the existing planner ----
  const prevRenderDay=renderDay;
  renderDay=function(...a){
    renderPopupList();
    try{renderDbd()}catch(e){console.error(e)}
    const r=prevRenderDay.apply(this,a);
    try{
      markInPlan($('matineeList'),state.active);markInPlan($('eveningList'),state.active);
      if(open){markInPlan($('pcList'),open.date);markTight($('pcList'),open.date)}
      markTight($('matineeList'),state.active);markTight($('eveningList'),state.active);
      if(dbd){markInPlan($('dbdList'),state.active);markTight($('dbdList'),state.active)}
      // Day-by-day summary: the extra Morning / Late choices.
      const ch=choices()[state.active]||{},line=(k,c)=>`<div class="pc-extra-choice">${SLOT_INFO[k].label}: <b data-show="${esc(c.name)}">${esc(cleanShowTitle(c.name))}</b>${kindPill(c.name)} · ${esc(c.time)}</div>`;
      if(ch.morning&&$('matineeChoice'))$('matineeChoice').insertAdjacentHTML('afterbegin',line('morning',ch.morning));
      if(ch.early&&$('eveningChoice'))$('eveningChoice').insertAdjacentHTML('afterbegin',line('early',ch.early));
      if(ch.late&&$('eveningChoice'))$('eveningChoice').insertAdjacentHTML('beforeend',line('late',ch.late));
      renderPlanCal();
    }catch(e){console.error(e)}
    return r;
  };
  const prevCommit=commitChoice;
  commitChoice=function(name,time,...rest){
    if(!tightOk){
      const list=clashes(state.active,name,time,sessionOf(time));
      if(list.length){askTight(name,time,list);return}
    }
    tightOk=false;
    const r=prevCommit.call(this,name,time,...rest);
    closeSlot();
    closeDbdSlot();
    return r;
  };

  // Trip-wide show filter: every show playing on any trip day.
  availableNames=function(){
    const s=new Set();
    for(const d of days())for(const [n] of ((current()&&current().schedule[d])||[]))if(kindAllowed(n))s.add(n);
    return s;
  };
  const prevSidebar=renderSidebar;
  renderSidebar=function(...a){
    const r=prevSidebar.apply(this,a);
    try{
      const kinds=typeof window.mhExtraKinds==='function'&&window.mhExtraKinds()?'shows':'musicals';
      $('sidebarTitle').textContent=`${state.city==='london'?'London':'Broadway'} ${kinds} on your trip dates`;
      const c=$('availableCount');if(c)c.textContent=c.textContent.replace('available on this date','on your trip dates');
      const l=$('sidebarToggleLabel');if(l)l.textContent=l.textContent.replace(/^Filter musicals/,`Filter ${kinds}`);
      if(!$('musicalList').querySelector('.musical-row')&&state.start)$('musicalList').innerHTML=`<div class="empty">No ${kinds} are listed for your dates yet.</div>`;
    }catch(e){console.error(e)}
    return r;
  };

  // Tabs: Calendar (default) | Day by day. "My calendar" is folded into the new calendar.
  showTab=function(which){
    const p=which!=='schedule';
    $('planCalView').classList.toggle('active',p);$('planCalTab').classList.toggle('active',p);
    $('scheduleView').classList.toggle('active',!p);$('scheduleTab').classList.toggle('active',!p);
    $('calendarView').classList.remove('active');$('calendarTab').classList.remove('active');
    document.body.classList.toggle('pc-mode',p);
    try{localStorage.setItem('musicalPlannerView',p?'calendar':'schedule')}catch(e){}
    dbd=null;
    if(typeof state!=='undefined'&&state.start&&state.active)try{renderDay()}catch(e){}
    if(p)renderPlanCal();
  };
  $('planCalTab').onclick=()=>showTab('calendar');
  $('scheduleTab').onclick=()=>showTab('schedule');
  $('pcDatesBtn').onclick=()=>{const b=$('changeDatesBtn');if(b)b.click()};
  $('pcClose').onclick=closeSlot;
  $('pcSearchBox').innerHTML=searchHtml('pc');
  bindSearch('pc',()=>open);
  $('pcOverlay').addEventListener('click',e=>{if(e.target===$('pcOverlay'))closeSlot()});
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||(!open&&!dbd))return;
    // Leave Escape to a dialog opened on top (duplicate / deselect confirmation).
    if([...document.querySelectorAll('.overlay:not(.hidden)')].some(o=>o.id!=='pcOverlay'))return;
    if(open)closeSlot();else if($('scheduleView').classList.contains('active'))closeDbdSlot();
  });
  let initial='calendar';try{initial=localStorage.getItem('musicalPlannerView')||'calendar'}catch(e){}
  showTab(initial);
  window.mhRenderPlanCal=renderPlanCal;
  window.mhOpenSlot=openSlot;
})();
