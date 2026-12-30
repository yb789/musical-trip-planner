// "Find a show" inside the planner (Yuval, 22 Nov 2026; step 2 of the show search).
// Above the calendar: type a show's name and choose it from the drop-down (10 Dec 2026, Yuval).
// The calendar then shows a coloured dot on every slot of the trip where that show plays (also in
// the Day by day slots; calendar-planner.js draws them through window.mhSearchDots). Tapping a
// slot with a dot puts that show there (window.mhSearchTap): the same path as the Choose buttons,
// so the "already selected" and "tight timing" questions still appear, and a slot that already
// holds another show asks before swapping. Once the show is in the plan its dots go. Up to four
// shows can be on the calendar at once, each in its own colour, listed under the box with an ✕.
// A show whose type is switched off (a play, say) or that was unticked in the filter is still
// found, with one button to bring it back. A show that is in the guide but not on these dates says
// so and links to its page. Matching is shared with the opening-screen box (static/show-search.js,
// window.mtpShowSearch.find). Inlined by patch-planner-find.mjs.
(function(){
  const $=id=>document.getElementById(id);
  const box=$('pfBox'),input=$('pfInput'),out=$('pfResults'),list=$('pfList');
  if(!box||!input||!out||!list)return;
  const MAX=6,MAX_SHOWN=4;
  // Each show searched gets its own colour, the next one round (10 Dec 2026, Yuval: "every
  // show I search gets the same colour" — the first free colour was taken, and a show leaves the list
  // once it is added, so the next search was pink again). A show keeps its colour if searched again.
  const COLORS=['#e0457b','#1e88e5','#f29900','#8e44ad','#16a34a','#0d9488'];
  const colorOf=new Map();let nextColor=0;
  function colorFor(name){
    if(colorOf.has(name))return colorOf.get(name);
    let c=COLORS[nextColor%COLORS.length];
    // never the same colour as a show still marked, when another is free
    for(let i=0;i<COLORS.length&&shown.some(s=>s.color===c);i++)c=COLORS[++nextColor%COLORS.length];
    nextColor++;colorOf.set(name,c);return c;
  }
  const day=d=>fmt(d,{weekday:'short',day:'numeric',month:'short'});
  const squash=v=>String(v||'').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g,'').replace(/&/g,'and').replace(/[^a-z0-9]+/g,'');
  const track=(ev,show)=>{try{if(window.mtpTrack)window.mtpTrack(ev,{show})}catch(e){}};
  const slotOf=t=>typeof sessionOf==='function'?sessionOf(t):(mins(t)<1020?'matinee':'evening');
  const SLOT_WORD={morning:'morning show',matinee:'matinee',early:'early evening show',evening:'evening show',late:'late show'};
  let seq=0,lastNone='',noneTimer=0,active=0;
  let shown=[]; // [{name,color}]: the shows whose dots are on the calendar

  const loaded=()=>!!(state.start&&state.end&&current()&&current().schedule&&Object.keys(current().schedule).length);
  // Every show with a performance on a trip day: name -> [{d,t}], whatever its type or the filter.
  function tripShows(){
    const m=new Map(),sch=current().schedule;
    for(const d of days())for(const [n,t] of (sch[d]||[])){if(!m.has(n))m.set(n,[]);m.get(n).push({d,t})}
    for(const l of m.values())l.sort((a,b)=>a.d.localeCompare(b.d)||mins(a.t)-mins(b.t));
    return m;
  }
  const excluded=name=>(state.excluded[state.city]||new Set()).has(name);
  const onCalendar=name=>kindAllowed(name)&&!excluded(name);
  const perfsAt=(name,date,slot)=>((current()&&current().schedule[date])||[]).filter(([n,t])=>n===name&&slotOf(t)===slot).map(([,t])=>t);
  const redraw=()=>{try{renderDay()}catch(e){console.error(e)}}; // redraws the calendar and the day-by-day slots

  // ---- the dots (called by calendar-planner.js for every slot it draws) ----
  window.mhSearchDots=function(date,slot,choice){
    if(!shown.length||!current())return '';
    const here=shown.filter(s=>onCalendar(s.name)&&!(choice&&choice.name===s.name)&&perfsAt(s.name,date,slot).length);
    if(!here.length)return '';
    return `<span class="pf-dots">${here.map(s=>`<span class="pf-dot" style="--dot:${s.color}" data-dot="${esc(s.name)}" title="${esc(cleanShowTitle(s.name))} plays then"></span>`).join('')}</span><span class="pf-sr"> (${here.map(s=>esc(cleanShowTitle(s.name))).join(', ')} plays then)</span>`;
  };
  // A tap on a slot: when exactly one dotted show plays then, put it there and say so (true).
  // Otherwise the slot's usual list opens (false).
  window.mhSearchTap=function(date,slot){
    if(!shown.length||!current())return false;
    const cur=(choices()[date]||{})[slot];
    const here=shown.filter(s=>onCalendar(s.name)&&!(cur&&cur.name===s.name)&&perfsAt(s.name,date,slot).length);
    if(here.length!==1)return false;
    const name=here[0].name,times=perfsAt(name,date,slot);
    if(times.length!==1)return false;
    if(cur)askSwap(name,date,times[0],cur);
    else add(name,date,times[0]);
    return true;
  };

  // ---- "swap it?" when the slot already holds another show ----
  let asking=null;
  function askSwap(name,date,time,cur){
    let o=$('pfAskOverlay');
    if(!o){
      if(window.mhCloseX)window.mhCloseX.pfAskOverlay=()=>{const b=$('pfAskNo');if(b)b.click()};
      o=document.createElement('div');o.id='pfAskOverlay';o.className='overlay hidden';
      o.innerHTML='<div class="modal" role="dialog" aria-modal="true" aria-labelledby="pfAskTitle"><h2 id="pfAskTitle">Swap this show?</h2><p id="pfAskText"></p><div class="actions"><button type="button" id="pfAskNo"></button><button type="button" id="pfAskYes" class="primary">Yes, swap</button></div></div>';
      document.body.appendChild(o);
      $('pfAskNo').onclick=()=>{asking=null;o.classList.add('hidden')};
      $('pfAskYes').onclick=()=>{const a=asking;asking=null;o.classList.add('hidden');if(a)add(a.name,a.date,a.time)};
    }
    asking={name,date,time};
    $('pfAskText').innerHTML=`Your ${esc(day(date))} ${SLOT_WORD[slotOf(time)]||'show'} is already <b translate="no">${esc(cleanShowTitle(cur.name))}</b> at ${esc(cur.time)}. Swap it for <b translate="no">${esc(cleanShowTitle(name))}</b> at ${esc(time)}?`;
    $('pfAskNo').textContent=`No, keep ${cleanShowTitle(cur.name)}`;
    o.classList.remove('hidden');
    $('pfAskYes').focus({preventScroll:true});
  }

  // ---- putting a show in the plan ----
  // The show leaves the calendar's dots once commitChoice stores it, also when that happens later,
  // after the "already selected" or "tight timing" question. Any other way of choosing forgets it.
  let pending=null,fromFind=false;
  const prevAttempt=attemptChoice;
  attemptChoice=function(...a){if(!fromFind)pending=null;return prevAttempt.apply(this,a)};
  const prevCommit=commitChoice;
  commitChoice=function(name,time,...rest){
    const r=prevCommit.call(this,name,time,...rest);
    if(pending&&pending.name===name&&pending.time===time&&pending.date===state.active){
      const ch=choices()[state.active]||{};
      if(MH_SESSIONS.some(k=>ch[k]&&ch[k].name===name&&ch[k].time===time)){
        pending=null;shown=shown.filter(s=>s.name!==name);
        $('pfStatus').textContent=`${cleanShowTitle(name)} added: ${day(state.active)} at ${time}.`;
        redraw();
      }
    }
    return r;
  };
  function add(name,date,time){
    state.active=date;
    try{renderDays()}catch(x){}
    track('show_search',cleanShowTitle(name));
    pending={name,date,time};fromFind=true;
    try{attemptChoice(name,time)}finally{fromFind=false}
  }

  // ---- the box ----
  function draw(html,status){
    out.innerHTML=html;out.hidden=!html;
    if(status!==undefined)$('pfStatus').textContent=status||'';
  }
  function optionHtml(h,trip,i){
    const perfs=trip.get(h.name),n=new Set(perfs.map(p=>p.d)).size;
    return `<li role="option" id="pfOpt${i}" class="pf-opt${i===active?' active':''}" data-name="${esc(h.name)}" aria-selected="${i===active}"><b translate="no">${esc(h.title)}</b>${kindPill(h.name)}<span class="pf-opt-sum">${n} of your ${days().length} day${days().length===1?'':'s'} · ${perfs.length} time${perfs.length===1?'':'s'}${onCalendar(h.name)?'':' · hidden in your filter'}</span></li>`;
  }
  function closeList(){list.hidden=true;list.innerHTML='';input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant')}
  function openList(hits,trip){
    if(active>=hits.length)active=0;
    list.innerHTML=hits.map((h,i)=>optionHtml(h,trip,i)).join('');
    list.hidden=false;input.setAttribute('aria-expanded','true');
    input.setAttribute('aria-activedescendant','pfOpt'+active);
  }
  // The names (as the schedule writes them) that match what was typed, best first. Also used by the
  // search box inside a slot's list (calendar-planner.js), through window.mhPlannerFind.match.
  function matchNames(text,names){
    const items=[...names].map(name=>{const g=guideFor(name);return {name,title:cleanShowTitle(name),match:[squash(name),...(g?[squash(g.title),...(g.match||[])]:[])],familiar:!!(g&&g.familiar)}});
    return window.mtpShowSearch.find(items,text);
  }
  const hitsFor=(text,trip)=>matchNames(text,trip.keys()).slice(0,MAX);
  // A name that is not on these dates: is it in the guide at all? -> {html,status,unknown}
  function outside(text,datesId){
    return window.mtpShowSearch._search(text,state.city).then(found=>{
      const here=found.filter(s=>s.city===state.city)[0],there=found.filter(s=>s.city!==state.city)[0];
      const place=c=>c==='london'?'London':'New York';
      if(here)return {status:'Not playing on your dates',html:`<div class="pf-msg"><b translate="no">${esc(here.title)}</b> has no performances listed on your dates${here.ended?' (its run has ended)':here.upcoming?' (it has not opened yet)':''}. <a href="${esc(here.href)}">See its page for other dates</a>, or <button type="button" class="pf-link" id="${datesId}">change your dates</button>.</div>`};
      if(there)return {status:'Plays in the other city',html:`<div class="pf-msg"><b translate="no">${esc(there.title)}</b> plays in ${place(there.city)}; this plan is for ${place(state.city)}. <a href="${esc(there.href)}">See its page</a>.</div>`};
      return {status:'No shows found',unknown:true,html:''};
    });
  }
  // Counted once the visitor has stopped typing, so half-typed names are not stored.
  function countNone(text){
    clearTimeout(noneTimer);
    const said=String(text).toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().slice(0,40);
    if(said.length>=3&&said!==lastNone)noneTimer=setTimeout(()=>{lastNone=said;track('show_search_none',said)},1500);
  }
  // The shows on the calendar, each with its colour, how often it plays and an ✕.
  function chipsHtml(trip){
    if(!shown.length)return '';
    const rows=shown.map(s=>{
      const perfs=trip.get(s.name)||[],n=new Set(perfs.map(p=>p.d)).size,t=cleanShowTitle(s.name);
      let note='';
      if(!kindAllowed(s.name)){
        const b=typeof window.mhKindBoxFor==='function'?window.mhKindBoxFor(s.name):null;
        note=b?`<div class="pf-note">“${esc(b.label)}” is switched off in your planner, so this show has no dots yet. <button type="button" class="pf-on" data-kind="${esc(b.id)}">Show ${esc(b.label)}</button></div>`
          :'<div class="pf-note">This type of show is switched off in your planner.</div>';
      }else if(excluded(s.name))note=`<div class="pf-note">You unticked this show in the filter, so it has no dots yet. <button type="button" class="pf-tick" data-name="${esc(s.name)}">Tick it back</button></div>`;
      return `<li class="pf-chip" data-show-name="${esc(s.name)}"><span class="pf-dot" style="--dot:${s.color}" aria-hidden="true"></span><span class="pf-chip-text"><b translate="no">${esc(t)}</b> · plays on ${n} of your ${days().length} day${days().length===1?'':'s'}</span><button type="button" class="pf-x" data-name="${esc(s.name)}" aria-label="Take ${esc(t)} off the calendar" title="Take it off the calendar">✕</button>${note}</li>`;
    }).join('');
    return `<ul class="pf-chips" aria-label="Shows marked on the calendar">${rows}</ul>`;
  }
  function pick(name){
    if(!shown.some(s=>s.name===name)){
      if(shown.length>=MAX_SHOWN)shown.shift(); // the oldest one makes room
      shown.push({name,color:colorFor(name)});
    }
    input.value='';active=0;closeList();
    render();redraw();
    $('pfStatus').textContent=`${cleanShowTitle(name)}: its performances are marked with a dot on the calendar. Tap a slot with a dot to choose it.`;
    // Bring the first dot into view (the calendar is below the box).
    const dot=document.querySelector(`#planCal .pf-dot[data-dot="${CSS.escape(name)}"]`);
    if(dot&&dot.scrollIntoView)try{dot.scrollIntoView({block:'center',behavior:'smooth'})}catch(e){}
  }
  function render(){
    clearTimeout(noneTimer);
    box.hidden=!loaded();
    if(box.hidden){closeList();draw('');return}
    const trip=tripShows();
    shown=shown.filter(s=>trip.has(s.name)); // dates changed: drop shows that no longer play
    const chips=chipsHtml(trip);
    $('pfHint').hidden=!shown.some(s=>onCalendar(s.name));
    const text=input.value,mine=++seq;
    if(squash(text).length<2||!window.mtpShowSearch){closeList();draw(chips);return}
    const hits=hitsFor(text,trip);
    if(hits.length){
      draw(chips,`${hits.length} show${hits.length===1?'':'s'} found on your dates. Choose one to mark it on the calendar.`);
      if(document.activeElement===input||!list.hidden)openList(hits,trip);
      return;
    }
    closeList();
    draw(chips);
    outside(text,'pfDates').then(o=>{
      if(mine!==seq)return;
      draw((o.html||`<div class="pf-msg">No show called “${esc(text.trim())}” on your dates or in our guide. Check the spelling, or open the filter below to see everything that is playing.</div>`)+chips,o.status);
      if(o.unknown)countNone(text);
      const b=$('pfDates');if(b)b.onclick=()=>{const c=$('changeDatesBtn');if(c)c.click()};
    },()=>{});
  }

  input.setAttribute('role','combobox');input.setAttribute('aria-autocomplete','list');
  input.setAttribute('aria-controls','pfList');input.setAttribute('aria-expanded','false');
  input.addEventListener('input',()=>{active=0;render()});
  input.addEventListener('focus',()=>{if(list.hidden&&squash(input.value).length>=2)render()});
  input.addEventListener('keydown',e=>{
    const opts=list.hidden?[]:[...list.querySelectorAll('.pf-opt')];
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      if(!opts.length){render();return}
      active=(active+(e.key==='ArrowDown'?1:opts.length-1))%opts.length;
      opts.forEach((o,i)=>{o.classList.toggle('active',i===active);o.setAttribute('aria-selected',String(i===active))});
      input.setAttribute('aria-activedescendant','pfOpt'+active);
      if(opts[active].scrollIntoView)try{opts[active].scrollIntoView({block:'nearest'})}catch(x){}
    }else if(e.key==='Enter'){
      if(opts.length){e.preventDefault();pick(opts[Math.min(active,opts.length-1)].dataset.name)}
    }else if(e.key==='Escape'){
      if(opts.length){e.preventDefault();e.stopPropagation();closeList()}
      else if(input.value){e.preventDefault();e.stopPropagation();input.value='';render()}
    }
  });
  // mousedown, so the box keeps the focus and the list does not close before the tap counts
  list.addEventListener('mousedown',e=>{if(e.target.closest('.pf-opt'))e.preventDefault()});
  list.addEventListener('click',e=>{const o=e.target.closest('.pf-opt');if(o)pick(o.dataset.name)});
  // a button redrawn by the click is no longer in the page: not "outside"
  document.addEventListener('click',e=>{if(!list.hidden&&e.target.isConnected&&!box.contains(e.target))closeList()});
  $('pfClear').onclick=()=>{input.value='';render();input.focus()};
  out.addEventListener('click',e=>{
    const t=e.target.closest('button');if(!t)return;
    if(t.classList.contains('pf-x')){
      shown=shown.filter(s=>s.name!==t.dataset.name);render();redraw();
    }else if(t.classList.contains('pf-on')){
      if(typeof window.mhSetKind==='function')window.mhSetKind(t.dataset.kind,true);
      render();redraw();
    }else if(t.classList.contains('pf-tick')){
      state.excluded[state.city].delete(t.dataset.name);
      save();renderSidebar();renderDay();
    }
  });
  // Keep the box in step with the plan, the filter and the dates.
  const prevRenderDay=renderDay;
  renderDay=function(...a){const r=prevRenderDay.apply(this,a);try{render()}catch(e){console.error(e)}return r};
  document.addEventListener('mh-kinds-change',()=>{try{render()}catch(e){}});
  render();
  window.mhPlannerFind={render,match:matchNames,outside,countNone,stopCount:()=>clearTimeout(noneTimer),shown:()=>shown.map(s=>({...s}))};
})();
