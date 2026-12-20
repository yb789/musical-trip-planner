// PLAN_REVEAL (10 Dec 2026, Yuval): "when you finish planning I want, before the creation of the
// pdf, a nice animated view of the plan as a schedule (diary) that shows the finished plan with the
// chosen shows in the correct places". By "diary" he means the calendar.
// "Finish planning" used to ask "Are you finished?". It now shows the trip as a calendar instead:
// the days appear one after another, then each chosen show drops into its day and slot, in the
// order of the trip. Below it: "← Change something" (back to the planner, nothing changes) and
// "Looks good: tickets & PDF →" (the same "Yes, I'm finished" button as before, so booking,
// exports, sharing and the gift card carry on as they did). It takes about three seconds, a tap
// on the calendar (or "Skip") shows it at once, and it does not move at all for people whose
// phone or computer is set to reduce motion. With no show chosen yet the old question stays.
(function(){
  const $=id=>document.getElementById(id);
  const box=$('finishConfirm');if(!box)return;
  const SLOT={
    morning:{icon:'🌅',label:'Morning'},
    matinee:{icon:'☀️',label:'Matinee'},
    early:{icon:'🌇',label:'Early evening'},
    evening:{icon:'🌙',label:'Evening'},
    late:{icon:'🌌',label:'Late'}
  };
  const SESSIONS=typeof MH_SESSIONS!=='undefined'?MH_SESSIONS:['matinee','evening'];
  const title=n=>typeof cleanShowTitle==='function'?cleanShowTitle(n):n;
  const kind=n=>{try{return typeof kindOfShow==='function'?kindOfShow(n):''}catch(e){return ''}};
  const part=(n,t,d)=>{try{return typeof partLabel==='function'?partLabel(n,t,d):''}catch(e){return ''}};
  const venue=c=>{if(c.venue)return c.venue;try{const g=typeof guideFor==='function'?guideFor(c.name):null;return (g&&g.venue)||''}catch(e){return ''}};

  // The old question, kept for a plan with no shows in it.
  const h2=box.querySelector('h2'),p=box.querySelector('p'),no=$('finishNo'),yes=$('finishYes');
  const OLD={h2:h2.textContent,p:p.textContent,no:no.textContent,yes:yes.textContent};
  const head=document.createElement('div');head.className='pr-head';head.hidden=true;
  head.innerHTML='<div class="pr-bulbs" aria-hidden="true"></div><h2 id="prTitle">Your trip at a glance</h2><div id="prTrip" class="pr-trip"></div><button type="button" class="pr-skipbtn" id="prSkip">Skip ▸</button>';
  const cal=document.createElement('div');cal.id='prCal';cal.className='pr-cal';cal.hidden=true;
  const sum=document.createElement('p');sum.id='prSum';sum.className='pr-sum';sum.hidden=true;
  h2.before(head);
  box.querySelector('.actions').before(cal,sum);
  let timer=0;

  function tripShows(){
    const out=[],all=choices()||{};
    for(const d of days())for(const k of SESSIONS){const c=all[d]&&all[d][k];if(c&&c.name)out.push({d,k,c})}
    return out;
  }
  function finish(){
    clearTimeout(timer);
    box.classList.remove('pr-playing');
  }
  function render(){
    clearTimeout(timer);
    const trip=state.start&&state.end?days():[];
    const shows=trip.length?tripShows():[];
    const on=shows.length>0;
    box.classList.toggle('pr-on',on);
    head.hidden=cal.hidden=sum.hidden=!on;
    h2.hidden=p.hidden=on;
    no.textContent=on?'← Change something':OLD.no;
    yes.textContent=on?'Looks good: tickets & PDF →':OLD.yes;
    if(!on){h2.textContent=OLD.h2;p.textContent=OLD.p;cal.innerHTML='';box.classList.remove('pr-playing');return}

    const city=state.city==='london'?'London · West End':'New York · Broadway';
    $('prTrip').textContent=`${city} · ${fmt(trip[0],{weekday:'short',day:'numeric',month:'short'})} – ${fmt(trip[trip.length-1],{weekday:'short',day:'numeric',month:'short',year:'numeric'})}`;
    // Timing: days come in first (at most ~0.7 s together), then the shows drop in one by one,
    // all of them within about 2.2 s however long the trip is.
    // Only the days that have a show (20 Dec 2026, Yuval: "when you show the final schedule show
    // only dates with shows scheduled"). Free days stay in the planner's calendar, not here.
    const showDays=trip.filter(d=>shows.some(s=>s.d===d));
    const dayStep=Math.min(90,700/showDays.length);
    const showsAt=showDays.length*dayStep+250;
    const showStep=Math.min(320,2200/shows.length);
    const order=new Map(shows.map((s,i)=>[s.d+'|'+s.k,i]));
    let html='';
    showDays.forEach((d,i)=>{
      const x=parseISO(d),ch=choices()[d]||{};
      let slots='';
      for(const k of SESSIONS){
        const c=ch[k],info=SLOT[k];
        if(c&&c.name){
          const n=order.get(d+'|'+k),pl=part(c.name,c.time,d),v=venue(c),booked=c.booked||c.bookingReference;
          slots+=`<div class="pr-show" data-slot="${k}" data-kind="${esc(c.kind||kind(c.name))}" style="--d:${Math.round(showsAt+n*showStep)}ms">`+
            `<span class="pr-lbl">${info.icon} ${info.label} · ${esc(c.time)}${pl?' · '+esc(pl):''}</span>`+
            `<b class="pr-name" translate="no">${esc(title(c.name))}</b>`+
            (v?`<span class="pr-venue" translate="no">${esc(v)}</span>`:'')+
            (booked?'<span class="pr-booked">✓ Booked</span>':'')+`</div>`;
        }else if(k==='matinee'||k==='evening'){
          slots+=`<div class="pr-free" data-slot="${k}">${info.icon} ${k==='matinee'?'Matinee':'Evening'} free</div>`;
        }
      }
      html+=`<div class="pr-day" data-date="${d}" style="--d:${Math.round(i*dayStep)}ms">`+
        `<div class="pr-date"><span class="pr-wd">${x.toLocaleDateString('en-GB',{weekday:'short'})}</span><b>${x.getDate()}</b><span class="pr-mon">${x.toLocaleDateString('en-GB',{month:'short'})}</span></div>`+
        `<div class="pr-slots">${slots}</div></div>`;
    });
    const end=Math.round(showsAt+(shows.length-1)*showStep+600);
    const nd=showDays.length;
    cal.style.setProperty('--cols',String(Math.min(showDays.length,4)));
    cal.style.setProperty('--end',end+'ms');
    cal.innerHTML=`<div class="pr-grid">${html}</div>`;
    sum.style.setProperty('--end',end+'ms');
    sum.textContent=`🎭 ${shows.length} show${shows.length===1?'':'s'} on ${nd} day${nd===1?'':'s'}. Change anything you like, or carry on to book the tickets and save the PDF.`;
    // Start the animation afresh each time the window opens.
    box.classList.remove('pr-playing');
    void cal.offsetWidth;
    box.classList.add('pr-playing');
    timer=setTimeout(finish,end+100);
  }
  cal.addEventListener('click',finish);
  $('prSkip').onclick=finish;
  const fb=$('finishBtn');
  if(fb)fb.addEventListener('click',()=>{try{render()}catch(e){console.error(e)}});
  window.mhPlanReveal={render,finish};
})();
