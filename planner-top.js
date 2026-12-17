// The top of the planner, made short (UX review of 10 Dec 2026, batch B; Yuval 14 Dec 2026: "do 1 and 2").
// On a phone the trip calendar used to start about 1,200 px down, under the header, a status box, the
// trip bar with five buttons, a second London / New York switch, a second trip line with its own
// "Change dates", the show search and the filter. Now:
//  - one trip bar: the trip in short ("🇬🇧 London · 14–17 Jan 2027"), the schedule line under it,
//    "Change", then "Help me choose", "Make it a gift" and "⋯" (Share plan, Clear all selections: a
//    red button does not belong among the main actions);
//  - the second city switch and the second trip line are hidden (Change does both; the buttons stay
//    in the page because other code uses them);
//  - the search and the filter are tighter (planner-top.css).
// Runs after every other planner script, so every button it moves already exists.
(function(){
  if(window.mtpPlannerTop)return;window.mtpPlannerTop=true;
  const $=id=>document.getElementById(id);
  const bar=document.querySelector('section.trip-bar'),tools=bar&&bar.querySelector('.tools');
  if(!bar||!tools)return;
  bar.classList.add('pt-bar');
  document.body.classList.add('pt-on');

  // The trip and its schedule line, then "Change".
  const label=$('rangeLabel'),info=label&&label.parentElement;
  const status=$('status');
  if(info){
    info.classList.add('pt-trip');
    if(status)info.appendChild(status); // "25 musicals are playing on your dates · updated just now"
  }
  const change=$('changeDatesBtn');
  if(change&&info){
    change.textContent='Change';
    change.title='Change the city or the dates';
    change.classList.add('pt-change');
    info.after(change);
  }

  // A short trip line: "🇬🇧 London · 14–17 Jan 2027" instead of "London · West End · 14 Jan 2027 –
  // 17 Jan 2027". The planner writes the long one whenever the trip changes; it is rewritten here.
  const MONTH={month:'short'};
  const dateOf=iso=>new Date(iso+'T12:00:00');
  function shortTrip(){
    try{
      if(typeof state==='undefined'||!state.start||!state.end)return '';
      const a=dateOf(state.start),b=dateOf(state.end),en='en-GB';
      const city=state.city==='broadway'?'🗽 New York':'🇬🇧 London';
      const m=d=>d.toLocaleDateString(en,MONTH);
      let dates;
      if(state.start===state.end)dates=`${a.getDate()} ${m(a)} ${a.getFullYear()}`;
      else if(a.getFullYear()!==b.getFullYear())dates=`${a.getDate()} ${m(a)} ${a.getFullYear()} – ${b.getDate()} ${m(b)} ${b.getFullYear()}`;
      else if(a.getMonth()!==b.getMonth())dates=`${a.getDate()} ${m(a)} – ${b.getDate()} ${m(b)} ${b.getFullYear()}`;
      else dates=`${a.getDate()}–${b.getDate()} ${m(b)} ${b.getFullYear()}`;
      return `${city} · ${dates}`;
    }catch(e){return ''}
  }
  if(label){
    const fix=()=>{const t=shortTrip();if(t&&label.textContent!==t){label.title=label.textContent;label.textContent=t}};
    new MutationObserver(fix).observe(label,{childList:true,characterData:true,subtree:true});
    fix();
  }

  // The show search: a shorter hint that says what it is, so its label can go on a phone.
  const pf=$('pfInput');if(pf)pf.placeholder='Find a show: Hamilton, Wicked…';

  // "⋯": Share plan and Start over (named "Clear all selections" until 17 Dec 2026, show-helper.js).
  const more=document.createElement('div');more.className='pt-more';
  more.innerHTML='<button type="button" id="ptMoreBtn" aria-label="More: share plan, start over" title="More" aria-haspopup="true" aria-expanded="false" aria-controls="ptMenu">⋯</button><div id="ptMenu" class="pt-menu" hidden></div>';
  tools.appendChild(more);
  const btn=$('ptMoreBtn'),menu=$('ptMenu');
  for(const id of ['shareBtn','clearAllBtnTop']){const b=$(id);if(b)menu.appendChild(b)}
  const setOpen=open=>{menu.hidden=!open;btn.setAttribute('aria-expanded',String(open))};
  btn.onclick=e=>{e.stopPropagation();setOpen(menu.hidden)};
  // A choice in the menu, a tap anywhere else or Escape closes it.
  menu.addEventListener('click',()=>setTimeout(()=>setOpen(false),0));
  document.addEventListener('click',e=>{if(!menu.hidden&&!more.contains(e.target))setOpen(false)});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!menu.hidden){setOpen(false);btn.focus()}});
  window.mtpOpenMoreMenu=()=>setOpen(true);
})();
