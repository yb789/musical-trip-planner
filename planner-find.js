// "Find a show" inside the planner (Yuval, 22 Nov 2026; step 2 of the show search).
// Above the calendar: type a show's name, choose it from the drop-down (10 Dec 2026, Yuval) and see
// every performance of it on the trip's days. A performance added this way gets a coloured dot on
// the calendar (choice.found, drawn by calendar-planner.js). If its slot already holds another show,
// the card asks before swapping it.
// Tapping a time puts that performance in the plan (same path as the Choose buttons, so the
// "already selected" and "tight timing" questions still appear). The days it plays are outlined on
// the calendar. A show whose type is switched off (a play, say) or that was unticked in the filter
// is still found, with one button to bring it back. A show that is in the guide but not on these
// dates says so and links to its page. Matching is shared with the opening-screen box
// (static/show-search.js, window.mtpShowSearch.find). Inlined by patch-planner-find.mjs.
(function(){
  const $=id=>document.getElementById(id);
  const box=$('pfBox'),input=$('pfInput'),out=$('pfResults');
  if(!box||!input||!out)return;
  const MAX=6;
  const day=d=>fmt(d,{weekday:'short',day:'numeric',month:'short'});
  const squash=v=>String(v||'').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g,'').replace(/&/g,'and').replace(/[^a-z0-9]+/g,'');
  const track=(ev,show)=>{try{if(window.mtpTrack)window.mtpTrack(ev,{show})}catch(e){}};
  let marked=[],seq=0,lastNone='',noneTimer=0,picked=null,typed='',active=0,asking=null;
  const list=$('pfList');if(!list)return;

  const loaded=()=>!!(state.start&&state.end&&current()&&current().schedule&&Object.keys(current().schedule).length);
  // Every show with a performance on a trip day: name -> [{d,t}], whatever its type or the filter.
  function tripShows(){
    const m=new Map(),sch=current().schedule;
    for(const d of days())for(const [n,t] of (sch[d]||[])){if(!m.has(n))m.set(n,[]);m.get(n).push({d,t})}
    for(const list of m.values())list.sort((a,b)=>a.d.localeCompare(b.d)||mins(a.t)-mins(b.t));
    return m;
  }
  const inPlanAt=(name,d,t)=>{const ch=choices()[d]||{};return MH_SESSIONS.some(k=>ch[k]&&ch[k].name===name&&ch[k].time===t)};
  const excluded=name=>(state.excluded[state.city]||new Set()).has(name);

  function mark(dates){
    marked=dates||[];
    document.querySelectorAll('#planCal .pc-day.pf-hit').forEach(n=>n.classList.remove('pf-hit'));
    for(const d of marked){const n=document.querySelector(`#planCal .pc-day[data-date="${d}"]`);if(n)n.classList.add('pf-hit')}
  }
  function showCard(name,perfs){
    const g=guideFor(name),venue=(showMeta(name).venue)||(g&&g.venue)||'';
    const allowed=kindAllowed(name),ex=excluded(name);
    let note='';
    if(!allowed){
      const b=typeof window.mhKindBoxFor==='function'?window.mhKindBoxFor(name):null;
      note=b?`<div class="pf-note">“${esc(b.label)}” is switched off in your planner, so this show is not on the calendar. <button type="button" class="pf-on" data-kind="${esc(b.id)}">Show ${esc(b.label)}</button></div>`
        :'<div class="pf-note">This type of show is switched off in your planner.</div>';
    }else if(ex)note=`<div class="pf-note">You unticked this show in the filter, so it is not on the calendar. <button type="button" class="pf-tick" data-name="${esc(name)}">Tick it back</button></div>`;
    if(asking&&asking.name===name){
      const a=asking;
      const slot={morning:'morning show',matinee:'matinee',early:'early evening show',evening:'evening show',late:'late show'}[typeof sessionOf==='function'?sessionOf(a.time):(mins(a.time)<1020?'matinee':'evening')]||'show';
      note+=`<div class="pf-note pf-ask" role="alert">Your ${esc(day(a.date))} ${slot} is already <b translate="no">${esc(cleanShowTitle(a.cur.name))}</b> at ${esc(a.cur.time)}. Swap it for <b translate="no">${esc(cleanShowTitle(name))}</b> at ${esc(a.time)}?<span class="pf-ask-btns"><button type="button" class="pf-swap">Yes, swap</button><button type="button" class="pf-keep">No, keep ${esc(cleanShowTitle(a.cur.name))}</button></span></div>`;
    }
    const byDay=new Map();
    for(const p of perfs){if(!byDay.has(p.d))byDay.set(p.d,[]);byDay.get(p.d).push(p.t)}
    const rows=[...byDay].map(([d,times])=>`<div class="pf-day"><span class="pf-date">${esc(day(d))}</span><span class="pf-times">${times.map(t=>{
      const on=inPlanAt(name,d,t),part=typeof partLabel==='function'?partLabel(name,t,d):'';
      return `<button type="button" class="pf-time${on?' on':''}" data-name="${esc(name)}" data-date="${d}" data-time="${esc(t)}"${on||!allowed||ex?' disabled':''} aria-label="${on?'In your plan: ':'Add '}${esc(cleanShowTitle(name))}, ${esc(day(d))} at ${esc(t)}">${on?'✓ ':''}${esc(t)}${part?' · '+esc(part):''}</button>`;
    }).join('')}</span></div>`).join('');
    const n=byDay.size;
    return `<article class="pf-show" data-show-name="${esc(name)}"><button type="button" class="pf-back">‹ Other shows</button><div class="pf-show-head"><b class="pf-title" data-show="${esc(name)}" translate="no">${esc(cleanShowTitle(name))}</b>${kindPill(name)}${venue?`<span class="pf-venue">${esc(venue)}</span>`:''}</div>
      <div class="pf-sum">Plays on ${n} of your ${days().length} day${days().length===1?'':'s'}. ${allowed&&!ex?'Tap a time to add it to your plan; it gets a <span class="pf-dot" aria-hidden="true"></span> dot on the calendar.':''}</div>${note}<div class="pf-days">${rows}</div></article>`;
  }
  function draw(html,status){
    out.innerHTML=html;out.hidden=!html;
    $('pfStatus').textContent=status||'';
  }
  // The drop-down under the box (10 Dec 2026, Yuval): the shows that match what was typed. Choosing
  // one shows its times on the trip's days (showCard); a tap on a time puts it in the plan.
  function optionHtml(h,trip,i){
    const perfs=trip.get(h.name),n=new Set(perfs.map(p=>p.d)).size;
    const off=!kindAllowed(h.name)||excluded(h.name);
    return `<li role="option" id="pfOpt${i}" class="pf-opt${i===active?' active':''}" data-name="${esc(h.name)}" aria-selected="${i===active}"><b translate="no">${esc(h.title)}</b>${kindPill(h.name)}<span class="pf-opt-sum">${n} of your ${days().length} day${days().length===1?'':'s'} · ${perfs.length} time${perfs.length===1?'':'s'}${off?' · hidden in your filter':''}</span></li>`;
  }
  function closeList(){list.hidden=true;list.innerHTML='';input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant')}
  function openList(hits,trip){
    if(active>=hits.length)active=0;
    list.innerHTML=hits.map((h,i)=>optionHtml(h,trip,i)).join('');
    list.hidden=false;input.setAttribute('aria-expanded','true');
    input.setAttribute('aria-activedescendant','pfOpt'+active);
  }
  function hitsFor(text,trip){
    const items=[...trip.keys()].map(name=>{const g=guideFor(name);return {name,title:cleanShowTitle(name),match:[squash(name),...(g?[squash(g.title),...(g.match||[])]:[])],familiar:!!(g&&g.familiar)}});
    return window.mtpShowSearch.find(items,text).slice(0,MAX);
  }
  function pick(name){
    typed=input.value;picked=name;asking=null;input.value=cleanShowTitle(name);
    closeList();render();
    const card=out.querySelector('.pf-show');if(card&&card.scrollIntoView)try{card.scrollIntoView({block:'nearest',behavior:'smooth'})}catch(e){}
  }
  function render(){
    clearTimeout(noneTimer);
    box.hidden=!loaded();
    const text=input.value,mine=++seq;
    if(box.hidden||squash(text).length<2||!window.mtpShowSearch){picked=null;closeList();draw('','');mark([]);$('pfHint').hidden=true;return}
    const trip=tripShows();
    // A show was chosen from the list: its times on the trip's days.
    if(picked&&trip.has(picked)){
      closeList();
      draw(showCard(picked,trip.get(picked)),`${cleanShowTitle(picked)}: its times on your dates`);
      const on=kindAllowed(picked)&&!excluded(picked);
      mark(on?[...new Set(trip.get(picked).map(p=>p.d))]:[]);
      $('pfHint').hidden=!on;
      return;
    }
    picked=null;
    const hits=hitsFor(text,trip);
    mark([]);$('pfHint').hidden=true;
    if(hits.length){
      draw('',`${hits.length} show${hits.length===1?'':'s'} found on your dates. Choose one to see its times.`);
      if(document.activeElement===input||!list.hidden)openList(hits,trip);
      return;
    }
    closeList();
    // Not on these dates: is it in the guide at all?
    window.mtpShowSearch._search(text,state.city).then(found=>{
      if(mine!==seq)return;
      const here=found.filter(s=>s.city===state.city)[0],there=found.filter(s=>s.city!==state.city)[0];
      const place=c=>c==='london'?'London':'New York';
      if(here)draw(`<div class="pf-msg"><b translate="no">${esc(here.title)}</b> has no performances listed on your dates${here.ended?' (its run has ended)':here.upcoming?' (it has not opened yet)':''}. <a href="${esc(here.href)}">See its page for other dates</a>, or <button type="button" class="pf-link" id="pfDates">change your dates</button>.</div>`,'Not playing on your dates');
      else if(there)draw(`<div class="pf-msg"><b translate="no">${esc(there.title)}</b> plays in ${place(there.city)}; this plan is for ${place(state.city)}. <a href="${esc(there.href)}">See its page</a>.</div>`,'Plays in the other city');
      else{
        draw(`<div class="pf-msg">No show called “${esc(text.trim())}” on your dates or in our guide. Check the spelling, or open the filter below to see everything that is playing.</div>`,'No shows found');
        const said=String(text).toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().slice(0,40);
        if(said.length>=3&&said!==lastNone)noneTimer=setTimeout(()=>{lastNone=said;track('show_search_none',said)},1500);
      }
      const b=$('pfDates');if(b)b.onclick=()=>{const c=$('changeDatesBtn');if(c)c.click()};
    },()=>{});
  }

  input.setAttribute('role','combobox');input.setAttribute('aria-autocomplete','list');
  input.setAttribute('aria-controls','pfList');input.setAttribute('aria-expanded','false');
  input.addEventListener('input',()=>{picked=null;asking=null;active=0;render()});
  input.addEventListener('focus',()=>{if(!picked&&list.hidden&&squash(input.value).length>=2)render()});
  input.addEventListener('keydown',e=>{
    const opts=list.hidden?[]:[...list.querySelectorAll('.pf-opt')];
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      if(!opts.length){if(!picked)render();return}
      active=(active+(e.key==='ArrowDown'?1:opts.length-1))%opts.length;
      opts.forEach((o,i)=>{o.classList.toggle('active',i===active);o.setAttribute('aria-selected',String(i===active))});
      input.setAttribute('aria-activedescendant','pfOpt'+active);
      if(opts[active].scrollIntoView)try{opts[active].scrollIntoView({block:'nearest'})}catch(x){}
    }else if(e.key==='Enter'){
      if(opts.length){e.preventDefault();pick(opts[Math.min(active,opts.length-1)].dataset.name)}
    }else if(e.key==='Escape'){
      if(opts.length){e.preventDefault();e.stopPropagation();closeList()}
      else if(input.value){e.preventDefault();e.stopPropagation();input.value='';picked=null;render()}
    }
  });
  // mousedown, so the box keeps the focus and the list does not close before the tap counts
  list.addEventListener('mousedown',e=>{if(e.target.closest('.pf-opt'))e.preventDefault()});
  list.addEventListener('click',e=>{const o=e.target.closest('.pf-opt');if(o)pick(o.dataset.name)});
  document.addEventListener('click',e=>{if(!list.hidden&&e.target.isConnected&&!box.contains(e.target))closeList()}); // a button redrawn by the click is no longer in the page: not "outside"
  $('pfClear').onclick=()=>{input.value='';picked=null;asking=null;render();input.focus()};
  // A choice made here is marked "found" (a coloured dot on the calendar). The flag is set on the
  // choice that commitChoice stores, also when it is stored later, after the "already selected" or
  // "tight timing" question. Any other way of choosing forgets the pending search pick.
  let pending=null,fromFind=false;
  const prevAttempt=attemptChoice;
  attemptChoice=function(...a){if(!fromFind)pending=null;return prevAttempt.apply(this,a)};
  const prevCommit=commitChoice;
  commitChoice=function(name,time,...rest){
    const r=prevCommit.call(this,name,time,...rest);
    if(pending&&pending.name===name&&pending.time===time&&pending.date===state.active){
      const ch=choices()[state.active]||{},k=MH_SESSIONS.find(x=>ch[x]&&ch[x].name===name&&ch[x].time===time);
      if(k){ch[k].found=true;pending=null;save();try{renderDays();renderDay()}catch(e){console.error(e)}}
    }
    return r;
  };
  function add(name,date,time){
    asking=null;
    state.active=date;
    try{renderDays()}catch(x){}
    track('show_search',cleanShowTitle(name));
    pending={name,date,time};fromFind=true;
    try{attemptChoice(name,time)}finally{fromFind=false} // asks first when the show is already in the plan or the timing is tight
  }
  out.addEventListener('click',e=>{
    const t=e.target.closest('button');if(!t)return;
    if(t.classList.contains('pf-time')){
      if(t.disabled)return;
      const {name,date,time}=t.dataset;
      // That slot already holds another show: ask before swapping it out.
      const k=typeof sessionOf==='function'?sessionOf(time):(mins(time)<1020?'matinee':'evening');
      const cur=(choices()[date]||{})[k];
      if(cur&&cur.name!==name){asking={name,date,time,cur};render();return}
      add(name,date,time);
    }else if(t.classList.contains('pf-swap')){
      if(asking)add(asking.name,asking.date,asking.time);
    }else if(t.classList.contains('pf-keep')){
      asking=null;render();
    }else if(t.classList.contains('pf-on')){
      if(typeof window.mhSetKind==='function')window.mhSetKind(t.dataset.kind,true);
      render();
    }else if(t.classList.contains('pf-tick')){
      state.excluded[state.city].delete(t.dataset.name);
      save();renderSidebar();renderDay();
    }else if(t.classList.contains('pf-back')){
      picked=null;asking=null;if(typed)input.value=typed;input.focus();render(); // back to the list for what was typed
    }
  });
  // Keep the results and the calendar outlines in step with the plan.
  const prevRenderDay=renderDay;
  renderDay=function(...a){const r=prevRenderDay.apply(this,a);try{render()}catch(e){console.error(e)}return r};
  const cal=$('planCal');
  if(cal&&window.MutationObserver)new MutationObserver(()=>{if(marked.length&&!cal.querySelector('.pc-day.pf-hit'))mark(marked)}).observe(cal,{childList:true});
  document.addEventListener('mh-kinds-change',()=>{try{render()}catch(e){}});
  render();
  window.mhPlannerFind={render};
})();
