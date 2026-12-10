// CLOSE_X (10 Dec 2026, Yuval): "if you opened something and regret it, there should be an X to
// close it and get back to where you were". Every window that opens over the planner gets the
// same ✕ in its top-right corner (the one the show-list window already had). It stays in view
// while a long window is scrolled on a phone, and pressing it does exactly what the window's own
// "No / Cancel / Close" button does, so nothing changes and you are back where you were.
// Escape does the same on a keyboard.
(function(){
  const $=id=>document.getElementById(id);
  const click=id=>{const b=$(id);if(b)b.click()};
  const plannerOpen=()=>{try{return !!(state.start&&state.end)}catch(e){return false}};
  // Window → what its ✕ does. Only windows with a safe "back out" action are listed: never the
  // "Searching…" window, and never a window whose only buttons would change the plan.
  const CLOSE={
    // Trip dates. Opened from the planner ("Change dates"): close it and keep the trip as it was.
    // Opened before any trip exists: back to the start screen, as its own link does.
    dateOverlay:()=>{
      if(plannerOpen()){
        try{$('startCity').value=state.city;if(document.body.dataset.city)document.body.dataset.city=state.city}catch(e){}
        $('dateOverlay').classList.add('hidden');
        const b=$('changeDatesBtn');if(b)b.focus({preventScroll:true});
      }else{$('dateOverlay').classList.add('hidden');location.hash='#/start'}
    },
    longTripOverlay:()=>click('longTripEdit'),
    duplicateOverlay:()=>click('duplicateNo'),
    deselectOverlay:()=>click('deselectNo'),
    clearOverlay:()=>click('clearNo'),
    tightOverlay:()=>click('tightNo'),
    finishOverlay:()=>{const c=$('finishConfirm');click(c&&!c.classList.contains('hidden')?'finishNo':'returnBtn')},
    leaveOverlay:()=>click('leaveStay'),
    giftOverlay:()=>click('giftClose'),
    ticketConfirmationOverlay:()=>click('ticketCancelBtn'),
  };
  const LABEL={finishOverlay:'Close and go back to the planner',dateOverlay:'Close without changing anything'};
  function add(id){
    const o=$(id);if(!o)return;
    const m=o.querySelector('.modal');if(!m||m.querySelector(':scope > .mx-close'))return;
    const b=document.createElement('button');
    b.type='button';b.className='mx-close';b.textContent='✕';
    b.setAttribute('aria-label',LABEL[id]||'Close');b.title='Close';
    b.onclick=e=>{e.preventDefault();e.stopPropagation();CLOSE[id]()};
    m.prepend(b);
  }
  function addAll(){for(const id in CLOSE)add(id)}
  addAll();
  // Some windows are only made the first time they are needed.
  new MutationObserver(addAll).observe(document.body,{childList:true});
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape')return;
    const open=[...document.querySelectorAll('.overlay:not(.hidden)')];
    const top=open[open.length-1];
    if(!top||!CLOSE[top.id])return;
    // These two already close themselves on Escape.
    if(top.id==='leaveOverlay'||top.id==='giftOverlay')return;
    e.preventDefault();CLOSE[top.id]();
  });
  window.mhCloseX=CLOSE;
})();
